import { Signal } from '@angular/core';
import { Payment } from '../domain/payment.model';

/**
 * Abstract repository port for Payments.
 */
export abstract class PaymentsRepository {
  abstract getPayments(): Signal<readonly Payment[]>;
  abstract recordCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    idempotencyKey?: string
  ): Promise<Payment>;
}
