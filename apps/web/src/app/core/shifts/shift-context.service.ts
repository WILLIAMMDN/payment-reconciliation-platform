import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, of, tap } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

import { ShiftsApiService } from './shifts-api.service';
import { ShiftRead } from './shifts-http.models';
import { getApiErrorMessage } from '../errors/api-error-mapper';

export const DEFAULT_DEV_BRANCH_ID = '00000000-0000-0000-0000-000000000010';
export const DEFAULT_DEV_REGISTER_ID = '00000000-0000-0000-0000-000000000020';

@Injectable({
  providedIn: 'root',
})
export class ShiftContextService {
  private readonly shiftsApi = inject(ShiftsApiService);

  readonly currentShift = signal<ShiftRead | null>(null);
  readonly activeRegisterId = signal<string>(DEFAULT_DEV_REGISTER_ID);
  readonly activeBranchId = signal<string>(DEFAULT_DEV_BRANCH_ID);
  readonly isLoading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  readonly isShiftOpen = computed(() => this.currentShift()?.status === 'OPEN');

  loadCurrentShift(registerId: string = this.activeRegisterId()): Observable<ShiftRead | null> {
    this.isLoading.set(true);
    this.error.set(null);

    return this.shiftsApi.getCurrentShift(registerId).pipe(
      tap((shift) => {
        this.currentShift.set(shift);
        this.isLoading.set(false);
      }),
      catchError((err: unknown) => {
        this.isLoading.set(false);
        // If 404 with active_shift_not_found, that's a normal expected state (no open shift)
        if (err instanceof HttpErrorResponse && err.status === 404) {
          this.currentShift.set(null);
          return of(null);
        }
        const message = getApiErrorMessage(err, 'Error al consultar el turno de caja');
        this.error.set(message);
        this.currentShift.set(null);
        return of(null);
      })
    );
  }

  loadShiftById(shiftId: string): Observable<ShiftRead> {
    this.isLoading.set(true);
    this.error.set(null);

    return this.shiftsApi.getShift(shiftId).pipe(
      tap((shift) => {
        this.currentShift.set(shift);
        this.isLoading.set(false);
      }),
      catchError((err: unknown) => {
        this.isLoading.set(false);
        const message = getApiErrorMessage(err, 'Error al consultar el turno de caja');
        this.error.set(message);
        throw err;
      })
    );
  }

  openShift(openingCash: string, registerId: string = this.activeRegisterId()): Observable<ShiftRead> {
    this.isLoading.set(true);
    this.error.set(null);

    return this.shiftsApi.openShift({ register_id: registerId, opening_cash: openingCash }).pipe(
      tap((shift) => {
        this.currentShift.set(shift);
        this.isLoading.set(false);
      }),
      catchError((err: unknown) => {
        this.isLoading.set(false);
        const message = getApiErrorMessage(err, 'Error al abrir el turno de caja');
        this.error.set(message);
        throw err;
      })
    );
  }

  setShift(shift: ShiftRead | null): void {
    this.currentShift.set(shift);
  }

  markClosed(closedAt?: string, closedByUserId?: string): void {
    const prev = this.currentShift();
    if (prev) {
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
    this.currentShift.set(null);
    this.error.set(null);
    this.isLoading.set(false);
  }
}

