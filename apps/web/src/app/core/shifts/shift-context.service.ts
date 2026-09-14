import { Injectable, computed, inject, signal } from '@angular/core';
import {
  Observable,
  Subject,
  catchError,
  finalize,
  of,
  shareReplay,
  switchMap,
  takeUntil,
  tap,
  throwError,
} from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

import { ShiftsApiService } from './shifts-api.service';
import { ShiftRead } from './shifts-http.models';
import { RegistersApiService } from '../registers/registers-api.service';
import { BranchRead, RegisterRead } from '../registers/registers-http.models';
import { getApiErrorMessage } from '../errors/api-error-mapper';

/** Legacy mock constants preserved for test isolation only */
export const DEFAULT_DEV_BRANCH_ID = '00000000-0000-0000-0000-000000000010';
export const DEFAULT_DEV_REGISTER_ID = '00000000-0000-0000-0000-000000000020';

@Injectable({
  providedIn: 'root',
})
export class ShiftContextService {
  private readonly shiftsApi = inject(ShiftsApiService);
  private readonly registersApi = inject(RegistersApiService);

  private contextBusinessId: string | null = null;
  private initializedBusinessId: string | null = null;
  private inFlightInitialization: {
    readonly businessId: string;
    readonly token: object;
    readonly request$: Observable<ShiftRead | null>;
  } | null = null;
  private readonly contextInvalidated$ = new Subject<void>();

  readonly currentShift = signal<ShiftRead | null>(null);
  readonly activeRegister = signal<RegisterRead | null>(null);
  readonly activeBranch = signal<BranchRead | null>(null);
  readonly activeRegisterId = computed(() => this.activeRegister()?.id ?? null);
  readonly activeBranchId = computed(() => this.activeBranch()?.id ?? null);
  readonly noRegisterAssigned = signal<boolean>(false);
  readonly isLoading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  readonly isShiftOpen = computed(() => this.currentShift()?.status === 'OPEN');
  readonly isConfigured = computed(() => this.activeRegister() !== null);

  /**
   * Initializes or loads the operational register and shift for the active business.
   * If canProvision is true (OWNER/ADMIN), it will ensure a primary branch and register exist.
   * If canProvision is false (WORKER), it strictly queries existing registers without mutating.
   */
  initShiftForBusiness(
    businessId: string,
    canProvision: boolean = false
  ): Observable<ShiftRead | null> {
    if (this.contextBusinessId === businessId && this.initializedBusinessId === businessId) {
      return of(this.currentShift());
    }

    if (this.inFlightInitialization?.businessId === businessId) {
      return this.inFlightInitialization.request$;
    }

    if (this.contextBusinessId !== businessId) {
      this.reset();
    }

    this.contextBusinessId = businessId;
    this.isLoading.set(true);
    this.error.set(null);
    this.noRegisterAssigned.set(false);

    const requestToken = {};
    const request$ = this.registersApi.ensureBranchAndRegister(canProvision).pipe(
      switchMap(({ branch, register }) => {
        if (this.contextBusinessId !== businessId) {
          return of(null);
        }

        if (branch) {
          this.activeBranch.set(branch);
        }
        if (register) {
          this.activeRegister.set(register);
          this.noRegisterAssigned.set(false);
          return this.fetchCurrentShift(register.id, businessId);
        }

        // No register available and cannot provision (e.g. WORKER entering before register setup)
        this.activeRegister.set(null);
        this.currentShift.set(null);
        this.noRegisterAssigned.set(true);
        this.isLoading.set(false);
        if (!canProvision) {
          this.error.set('No hay cajas configuradas en este negocio. Comunícate con un administrador.');
        }
        return of(null);
      }),
      tap(() => {
        if (this.contextBusinessId === businessId) {
          this.initializedBusinessId = businessId;
        }
      }),
      catchError((err: unknown) => {
        if (this.contextBusinessId === businessId) {
          const message = getApiErrorMessage(
            err,
            'Error al consultar o configurar la caja del negocio'
          );
          this.error.set(message);
        }
        return of(null);
      }),
      takeUntil(this.contextInvalidated$),
      finalize(() => {
        if (this.inFlightInitialization?.token === requestToken) {
          this.inFlightInitialization = null;
        }
        if (this.contextBusinessId === businessId) {
          this.isLoading.set(false);
        }
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.inFlightInitialization = { businessId, token: requestToken, request$ };
    return request$;
  }

  /**
   * Explicitly re-discovers the operational context after an infrastructure change.
   */
  refreshShiftForBusiness(
    businessId: string,
    canProvision: boolean = false
  ): Observable<ShiftRead | null> {
    this.reset();
    return this.initShiftForBusiness(businessId, canProvision);
  }

  loadCurrentShift(registerId?: string | null): Observable<ShiftRead | null> {
    const targetId = registerId ?? this.activeRegisterId();
    if (!targetId) {
      this.currentShift.set(null);
      this.isLoading.set(false);
      return of(null);
    }

    this.isLoading.set(true);
    this.error.set(null);

    const businessId = this.contextBusinessId;

    return this.fetchCurrentShift(targetId, businessId).pipe(
      finalize(() => {
        if (this.contextBusinessId === businessId) {
          this.isLoading.set(false);
        }
      })
    );
  }

  private fetchCurrentShift(
    registerId: string,
    businessId: string | null
  ): Observable<ShiftRead | null> {
    return this.shiftsApi.getCurrentShift(registerId).pipe(
      tap((shift) => {
        if (this.contextBusinessId === businessId) {
          this.currentShift.set(shift);
        }
      }),
      catchError((err: unknown) => {
        if (this.contextBusinessId !== businessId) {
          return of(null);
        }

        // If 404 with active_shift_not_found, that's a normal expected state (no open shift)
        if (err instanceof HttpErrorResponse && err.status === 404) {
          this.currentShift.set(null);
          return of(null);
        }
        const message = getApiErrorMessage(err, 'Error al consultar el turno de caja');
        this.error.set(message);
        this.currentShift.set(null);
        return throwError(() => err);
      }),
      takeUntil(this.contextInvalidated$)
    );
  }

  loadShiftById(shiftId: string): Observable<ShiftRead> {
    this.isLoading.set(true);
    this.error.set(null);

    const businessId = this.contextBusinessId;

    return this.shiftsApi.getShift(shiftId).pipe(
      tap((shift) => {
        if (this.contextBusinessId === businessId) {
          this.currentShift.set(shift);
          this.isLoading.set(false);
        }
      }),
      catchError((err: unknown) => {
        if (this.contextBusinessId === businessId) {
          this.isLoading.set(false);
          const message = getApiErrorMessage(err, 'Error al consultar el turno de caja');
          this.error.set(message);
        }
        throw err;
      }),
      takeUntil(this.contextInvalidated$)
    );
  }

  openShift(openingCash: string, registerId?: string | null): Observable<ShiftRead> {
    const targetId = registerId ?? this.activeRegisterId();
    if (!targetId) {
      const err = new Error('No hay una caja activa configurada para abrir turno.');
      this.error.set(err.message);
      throw err;
    }

    this.isLoading.set(true);
    this.error.set(null);

    const businessId = this.contextBusinessId;

    return this.shiftsApi.openShift({ register_id: targetId, opening_cash: openingCash }).pipe(
      tap((shift) => {
        if (this.contextBusinessId === businessId) {
          this.currentShift.set(shift);
          this.initializedBusinessId = businessId;
          this.isLoading.set(false);
        }
      }),
      catchError((err: unknown) => {
        if (this.contextBusinessId === businessId) {
          this.isLoading.set(false);
          const message = getApiErrorMessage(err, 'Error al abrir el turno de caja');
          this.error.set(message);
        }
        throw err;
      }),
      takeUntil(this.contextInvalidated$)
    );
  }

  setShift(shift: ShiftRead | null): void {
    this.currentShift.set(shift);
  }

  markClosed(closedAt?: string, closedByUserId?: string, shiftId?: string): void {
    const prev = this.currentShift();
    if (prev && shiftId && prev.id !== shiftId) {
      return;
    }
    if (prev && (!shiftId || prev.id === shiftId)) {
      this.currentShift.set({
        ...prev,
        status: 'CLOSED',
        closed_at: closedAt ?? new Date().toISOString(),
        closed_by_user_id: closedByUserId ?? prev.opened_by_user_id,
      });
    } else {
      this.currentShift.set(null);
    }
  }

  /**
   * Reset tenant-scoped shift data when switching business contexts.
   */
  reset(): void {
    this.contextInvalidated$.next();
    this.contextBusinessId = null;
    this.initializedBusinessId = null;
    this.inFlightInitialization = null;
    this.currentShift.set(null);
    this.activeRegister.set(null);
    this.activeBranch.set(null);
    this.noRegisterAssigned.set(false);
    this.error.set(null);
    this.isLoading.set(false);
  }
}
