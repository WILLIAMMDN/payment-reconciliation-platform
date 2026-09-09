import { Injectable, Signal, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { CashRepository } from './cash.repository';
import { CashClose, CashCloseInput, CashMovement, CashPosition } from '../domain/cash.model';
import { CashMovementsApiService } from './cash-movements-api.service';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';
import { parseExactMoneyToBigInt } from '../../../shared/domain/money';

@Injectable({
  providedIn: 'root',
})
export class HttpCashRepository extends CashRepository {
  private readonly movementsApi = inject(CashMovementsApiService);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);

  override getCashPosition(): Signal<CashPosition> {
    return this.store.cashPosition;
  }

  override getCashMovements(): Signal<readonly CashMovement[]> {
    return this.store.cashMovements;
  }

  override getActiveClose(): Signal<CashClose | null> {
    return this.store.activeClose;
  }

  override performCashClose(input: CashCloseInput): Promise<CashClose> {
    // Preserved as mock until FIN-002 backend exists
    return this.store.performCashClose(input);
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
      amountMinor: Number(parseExactMoneyToBigInt(read.amount)),
      amountString: read.amount,
      currency: read.currency,
      reason: read.reason,
      description: read.reason,
      reverses_cash_movement_id: read.reverses_cash_movement_id,
      createdAt: read.created_at,
    };

    this.store.cashMovements.update((prev) => [movement, ...prev]);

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
      amountMinor: Number(parseExactMoneyToBigInt(read.amount)),
      amountString: read.amount,
      currency: read.currency,
      reason: read.reason,
      description: `Reversión: ${read.reason}`,
      reverses_cash_movement_id: read.reverses_cash_movement_id,
      createdAt: read.created_at,
    };

    this.store.cashMovements.update((prev) => [movement, ...prev]);

    return movement;
  }
}
