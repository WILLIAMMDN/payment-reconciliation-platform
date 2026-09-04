import { Injectable, Signal, inject } from '@angular/core';
import { CashRepository } from './cash.repository';
import {
  CashClose,
  CashCloseInput,
  CashMovement,
  CashPosition,
} from '../domain/cash.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';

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
}
