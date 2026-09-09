import { Injectable, Signal, inject } from '@angular/core';
import { CashRepository } from './cash.repository';
import {
  CashClose,
  CashCloseInput,
  CashMovement,
  CashPosition,
} from '../domain/cash.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { parseExactMoneyToBigInt } from '../../../shared/domain/money';

@Injectable({
  providedIn: 'root',
})
export class InMemoryCashRepository extends CashRepository {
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
    return this.store.performCashClose(input);
  }

  override async createMovement(
    type: 'CASH_IN' | 'PAYOUT' | 'CASH_DROP',
    amount: string,
    reason: string
  ): Promise<CashMovement> {
    const movement: CashMovement = {
      id: `mov-${Date.now()}`,
      type,
      amount,
      amountString: amount,
      amountMinor: Number(parseExactMoneyToBigInt(amount)),
      currency: 'PEN',
      reason,
      description: reason,
      createdAt: new Date().toISOString(),
    };

    this.store.cashMovements.update((prev) => [movement, ...prev]);
    return movement;
  }

  override async reverseMovement(
    movementId: string,
    reason: string
  ): Promise<CashMovement> {
    const movement: CashMovement = {
      id: `rev-${Date.now()}`,
      type: 'REVERSAL',
      amount: '0.00',
      amountString: '0.00',
      amountMinor: 0,
      currency: 'PEN',
      reason,
      description: `Reversión: ${reason}`,
      reverses_cash_movement_id: movementId,
      createdAt: new Date().toISOString(),
    };

    this.store.cashMovements.update((prev) => [movement, ...prev]);
    return movement;
  }
}
