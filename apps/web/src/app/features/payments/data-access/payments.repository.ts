import { Signal } from '@angular/core';
import { Payment } from '../domain/payment.model';

/**
 * Abstract repository port for Payments.
 * PRODUCT-002 will substitute this with an HttpPaymentsRepository.
 */
export abstract class PaymentsRepository {
  abstract getPayments(): Signal<readonly Payment[]>;
}
