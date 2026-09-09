import { Injectable, Signal, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { PaymentsRepository } from './payments.repository';
import { Payment } from '../domain/payment.model';
import { PaymentsApiService } from './payments-api.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';
import { CashRepository } from '../../cash/data-access/cash.repository';

@Injectable({
  providedIn: 'root',
})
export class HttpPaymentsRepository extends PaymentsRepository {
  private readonly paymentsApi = inject(PaymentsApiService);
  private readonly store = inject(InMemorySessionStore);
  private readonly cashRepo = inject(CashRepository);

  override getPayments(): Signal<readonly Payment[]> {
    return this.store.payments;
  }

  override async recordCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    idempotencyKey?: string
  ): Promise<Payment> {
    const key = idempotencyKey || generateIdempotencyKey();

    const paymentRead = await firstValueFrom(
      this.paymentsApi.recordCashPayment(
        {
          sale_id: saleId,
          method: 'CASH',
          amount,
          currency,
        },
        key
      )
    );

    const payment: Payment = {
      id: paymentRead.id,
      saleId: paymentRead.allocation.sale_id,
      saleNumber,
      amount: paymentRead.amount,
      amountString: paymentRead.amount,
      currency: paymentRead.currency,
      method: 'CASH',
      status: 'RECORDED',
      createdAt: paymentRead.created_at,
      reference: 'Pago en efectivo registrado',
    };

    // Prepend to local session list
    this.store.payments.update((prev) => [payment, ...prev]);

    // Reload backend cash position if shift is active
    try {
      await this.cashRepo.refreshCashPosition();
    } catch {
      // Non-blocking
    }

    return payment;
  }
}
