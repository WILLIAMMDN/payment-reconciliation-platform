import { Injectable, Signal, inject } from '@angular/core';
import { PaymentsRepository } from './payments.repository';
import { Payment } from '../domain/payment.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { parseExactMoneyToBigInt } from '../../../shared/domain/money';

@Injectable({
  providedIn: 'root',
})
export class InMemoryPaymentsRepository extends PaymentsRepository {
  private readonly store = inject(InMemorySessionStore);

  override getPayments(): Signal<readonly Payment[]> {
    return this.store.payments;
  }

  override async recordCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string
  ): Promise<Payment> {
    const payment: Payment = {
      id: `pay-${Date.now()}`,
      saleId,
      saleNumber,
      amount,
      amountString: amount,
      amountMinor: Number(parseExactMoneyToBigInt(amount)),
      currency,
      method: 'CASH',
      status: 'RECORDED',
      createdAt: new Date().toISOString(),
      reference: 'Pago en efectivo registrado',
    };

    this.store.payments.update((prev) => [payment, ...prev]);
    return payment;
  }
}
