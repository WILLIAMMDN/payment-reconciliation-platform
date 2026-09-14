import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, tap } from 'rxjs';

import { CashRepository } from './cash.repository';
import {
  CashCloseRead,
  CashMovement,
  CashPositionRead,
} from '../domain/cash.model';
import { CashCloseApiService } from './cash-close-api.service';
import { CashMovementsApiService } from './cash-movements-api.service';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { ActiveBusinessState } from '../../../core/business/active-business-state.service';
import {
  ResidentRead,
  ResidentReadOptions,
  ResidentResource,
} from '../../../core/cache/resident-resource';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';

/**
 * The drawer position moves with every cash operation, so it is kept resident
 * for a shorter window than the operational lists.
 */
export const CASH_POSITION_TTL_MS = 15_000;

@Injectable({
  providedIn: 'root',
})
export class HttpCashRepository extends CashRepository {
  private readonly closeApi = inject(CashCloseApiService);
  private readonly movementsApi = inject(CashMovementsApiService);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);
  private readonly businessState = inject(ActiveBusinessState);

  private readonly positionSignal = signal<CashPositionRead | null>(null);
  private readonly activeCloseSignal = signal<CashCloseRead | null>(null);
  private readonly residentPosition = computed(() => {
    const position = this.positionSignal();
    return position?.shift_id === this.shiftContext.currentShift()?.id ? position : null;
  });
  private readonly residentClose = computed(() => {
    const close = this.activeCloseSignal();
    return close?.shift_id === this.shiftContext.currentShift()?.id ? close : null;
  });

  private readonly positionResource = new ResidentResource<CashPositionRead | null>(
    CASH_POSITION_TTL_MS
  );

  override getCashPosition(): Signal<CashPositionRead | null> {
    return this.residentPosition;
  }

  override getCashMovements(): Signal<readonly CashMovement[]> {
    return this.store.cashMovements;
  }

  override getActiveClose(): Signal<CashCloseRead | null> {
    return this.residentClose;
  }

  override loadCashPosition(shiftId: string): Observable<CashPositionRead> {
    return this.closeApi.getCashPosition(shiftId).pipe(
      tap((pos) => {
        if (this.shiftContext.currentShift()?.id === shiftId) {
          this.positionSignal.set(pos);
        }
      })
    );
  }

  override loadCashClose(shiftId: string): Observable<CashCloseRead> {
    return this.closeApi.getCashClose(shiftId).pipe(
      tap((close) => {
        if (this.shiftContext.currentShift()?.id === shiftId) {
          this.activeCloseSignal.set(close);
        }
      })
    );
  }

  override ensureCashPosition(
    options: ResidentReadOptions = {}
  ): ResidentRead<CashPositionRead | null> {
    const shift = this.openShiftId();
    if (shift === null) {
      // No open shift: there is no drawer position to fetch, so the read is
      // already satisfied and must not hold a page in a loading state.
      return {
        freshness: 'fresh',
        servedFromCache: true,
        revalidating: false,
        settled: Promise.resolve(null),
      };
    }

    const tenantKey = this.positionTenantKey(shift);
    return this.positionResource.read(
      tenantKey,
      () => firstValueFrom(this.loadCashPosition(shift)),
      options
    );
  }

  override async refreshCashPosition(): Promise<CashPositionRead | null> {
    const shift = this.openShiftId();
    if (shift === null) {
      return null;
    }
    // `reload` (not `load`): a refresh that follows a cash mutation must never
    // resolve with a response that was requested before the mutation.
    return this.positionResource.reload(this.positionTenantKey(shift), () =>
      firstValueFrom(this.loadCashPosition(shift))
    );
  }

  private openShiftId(): string | null {
    const shift = this.shiftContext.currentShift();
    return shift && shift.status === 'OPEN' ? shift.id : null;
  }

  /**
   * INVARIANT: a drawer position belongs to one business and one shift.
   * Keying on both means a business switch or a new shift can never reuse a
   * previous position.
   */
  private positionTenantKey(shiftId: string): string {
    return `${this.businessState.activeBusinessId() ?? 'none'}::${shiftId}`;
  }

  override async closeShift(
    shiftId: string,
    observedCash: string,
    currency: string,
    idempotencyKey: string
  ): Promise<CashCloseRead> {
    const response = await firstValueFrom(
      this.closeApi.closeShift(
        shiftId,
        {
          observed_cash: observedCash,
          currency,
        },
        idempotencyKey
      )
    );

    if (this.shiftContext.currentShift()?.id === response.shift_id) {
      this.activeCloseSignal.set(response);
      // The drawer is frozen by the close. Guard the invalidation with the
      // current shift id so a late response from a previous tenant cannot
      // invalidate the newly selected business context.
      this.positionResource.invalidate();
      this.shiftContext.markClosed(
        response.closed_at,
        response.closed_by_user_id,
        response.shift_id
      );
    }

    return response;
  }

  override async createMovement(
    type: 'CASH_IN' | 'PAYOUT' | 'CASH_DROP',
    amount: string,
    reason: string,
    idempotencyKey?: string
  ): Promise<CashMovement> {
    const shift = this.shiftContext.currentShift();
    if (!shift || shift.status !== 'OPEN') {
      throw new Error('El turno de caja no está abierto. Debes abrir caja primero.');
    }

    if (!reason || !reason.trim()) {
      throw new Error('El motivo del movimiento de caja es obligatorio.');
    }

    const key = idempotencyKey || generateIdempotencyKey();

    const read = await firstValueFrom(
      this.movementsApi.createCashMovement(
        {
          shift_id: shift.id,
          type,
          amount,
          currency: shift.currency,
          reason: reason.trim(),
        },
        key
      )
    );

    const movement: CashMovement = {
      id: read.id,
      type: read.type,
      amount: read.amount,
      amountString: read.amount,
      currency: read.currency,
      reason: read.reason,
      description: read.reason,
      reverses_cash_movement_id: read.reverses_cash_movement_id,
      createdAt: read.created_at,
    };

    if (this.shiftContext.currentShift()?.id !== shift.id) {
      return movement;
    }

    this.store.cashMovements.update((prev) => [movement, ...prev]);

    // Refresh cash position from backend authority without manual client calculations
    await this.refreshCashPosition();

    return movement;
  }

  override async reverseMovement(
    movementId: string,
    reason: string,
    idempotencyKey?: string
  ): Promise<CashMovement> {
    const shift = this.shiftContext.currentShift();
    if (!shift || shift.status !== 'OPEN') {
      throw new Error('El turno de caja no está abierto. Debes abrir caja primero.');
    }

    if (!reason || !reason.trim()) {
      throw new Error('El motivo de reversión es obligatorio.');
    }

    const key = idempotencyKey || generateIdempotencyKey();

    const read = await firstValueFrom(
      this.movementsApi.reverseCashMovement(
        movementId,
        { reason: reason.trim() },
        key
      )
    );

    const movement: CashMovement = {
      id: read.id,
      type: read.type,
      amount: read.amount,
      amountString: read.amount,
      currency: read.currency,
      reason: read.reason,
      description: `Reversión: ${read.reason}`,
      reverses_cash_movement_id: read.reverses_cash_movement_id,
      createdAt: read.created_at,
    };

    if (this.shiftContext.currentShift()?.id !== shift.id) {
      return movement;
    }

    this.store.cashMovements.update((prev) => [movement, ...prev]);

    // Refresh cash position from backend authority without manual client calculations
    await this.refreshCashPosition();

    return movement;
  }
}
