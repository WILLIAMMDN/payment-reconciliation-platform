import { Injectable, Signal, inject } from '@angular/core';
import { PaymentsRepository } from './payments.repository';
import { Payment } from '../domain/payment.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';

@Injectable({
  providedIn: 'root',
})
export class InMemoryPaymentsRepository extends PaymentsRepository {
  private readonly store = inject(InMemorySessionStore);

  override getPayments(): Signal<readonly Payment[]> {
    return this.store.payments;
  }
}
