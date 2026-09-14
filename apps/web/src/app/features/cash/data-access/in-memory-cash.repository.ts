import { Injectable, Signal, inject, signal } from '@angular/core';
import { Observable, of } from 'rxjs';
import { ResidentRead } from '../../../core/cache/resident-resource';
import { CashRepository } from './cash.repository';
import {
  CashCloseRead,
  CashMovement,
  CashPositionRead,
} from '../domain/cash.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { formatBigIntToExactMoney, parseExactMoneyToBigInt } from '../../../shared/domain/money';

@Injectable({
  providedIn: 'root',
})
export class InMemoryCashRepository extends CashRepository {
  private readonly store = inject(InMemorySessionStore);

  private readonly positionSignal = signal<CashPositionRead | null>({
    shift_id: 'shift-mock-001',
    currency: 'PEN',
    opening_cash: '150.00',
    cash_payments: '40.00',
    cash_in: '0.00',
    payout: '0.00',
    cash_drop: '0.00',
    reversals: {
      cash_in: '0.00',
      payout: '0.00',
      cash_drop: '0.00',
    },
    expected_cash: '190.00',
    calculated_at: new Date().toISOString(),
  });

  private readonly activeCloseSignal = signal<CashCloseRead | null>(null);

  override getCashPosition(): Signal<CashPositionRead | null> {
    return this.positionSignal.asReadonly();
  }

  override getCashMovements(): Signal<readonly CashMovement[]> {
    return this.store.cashMovements;
  }

  override getActiveClose(): Signal<CashCloseRead | null> {
    return this.activeCloseSignal.asReadonly();
  }

  override loadCashPosition(shiftId: string): Observable<CashPositionRead> {
    const pos: CashPositionRead = {
      shift_id: shiftId,
      currency: 'PEN',
      opening_cash: '150.00',
      cash_payments: '40.00',
      cash_in: '0.00',
      payout: '0.00',
      cash_drop: '0.00',
      reversals: {
        cash_in: '0.00',
        payout: '0.00',
        cash_drop: '0.00',
      },
      expected_cash: '190.00',
      calculated_at: new Date().toISOString(),
    };
    this.positionSignal.set(pos);
    return of(pos);
  }

  override loadCashClose(shiftId: string): Observable<CashCloseRead> {
    const close: CashCloseRead = {
      id: `close-${Date.now()}`,
      business_id: 'biz-1',
      shift_id: shiftId,
      currency: 'PEN',
      opening_cash: '150.00',
      cash_payments: '40.00',
      net_cash_in: '0.00',
      net_payouts: '0.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '190.00',
      observed_cash: '190.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: 'user-1',
      closed_at: new Date().toISOString(),
    };
    this.activeCloseSignal.set(close);
    return of(close);
  }

  override ensureCashPosition(): ResidentRead<CashPositionRead | null> {
    // Seeded in memory: always resident, never a network read.
    return {
      freshness: 'fresh',
      servedFromCache: true,
      revalidating: false,
      settled: Promise.resolve(null),
    };
  }

  override async refreshCashPosition(): Promise<CashPositionRead | null> {
    return this.positionSignal();
  }

  override async closeShift(
    shiftId: string,
    observedCash: string,
    currency: string,
    _idempotencyKey: string
  ): Promise<CashCloseRead> {
    void _idempotencyKey;
    const expected = this.positionSignal()?.expected_cash ?? '190.00';
    const diffBigInt = parseExactMoneyToBigInt(observedCash) - parseExactMoneyToBigInt(expected);
    const differenceAmount = formatBigIntToExactMoney(diffBigInt);
    const status = diffBigInt === 0n ? 'BALANCED' : 'DIFFERENCE';

    const close: CashCloseRead = {
      id: `close-${Date.now()}`,
      business_id: 'biz-1',
      shift_id: shiftId,
      currency,
      opening_cash: '150.00',
      cash_payments: '40.00',
      net_cash_in: '0.00',
      net_payouts: '0.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: expected,
      observed_cash: observedCash,
      difference_amount: differenceAmount,
      status,
      closed_by_user_id: 'user-1',
      closed_at: new Date().toISOString(),
    };

    this.activeCloseSignal.set(close);
    return close;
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
