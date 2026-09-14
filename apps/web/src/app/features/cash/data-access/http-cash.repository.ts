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
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';

@Injectable({
  providedIn: 'root',
})
export class HttpCashRepository extends CashRepository {
  private readonly closeApi = inject(CashCloseApiService);
  private readonly movementsApi = inject(CashMovementsApiService);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);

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

  override async refreshCashPosition(): Promise<CashPositionRead | null> {
    const shift = this.shiftContext.currentShift();
    if (shift && shift.status === 'OPEN') {
      return firstValueFrom(this.loadCashPosition(shift.id));
    }
    return null;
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
