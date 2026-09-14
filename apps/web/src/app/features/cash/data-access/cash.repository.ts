import { Signal } from '@angular/core';
import { Observable } from 'rxjs';
import { ResidentRead, ResidentReadOptions } from '../../../core/cache/resident-resource';
import {
  CashCloseRead,
  CashMovement,
  CashPositionRead,
} from '../domain/cash.model';

/**
 * Abstract repository port for Cash management and closing.
 */
export abstract class CashRepository {
  abstract getCashPosition(): Signal<CashPositionRead | null>;
  abstract getCashMovements(): Signal<readonly CashMovement[]>;
  abstract getActiveClose(): Signal<CashCloseRead | null>;
  abstract loadCashPosition(shiftId: string): Observable<CashPositionRead>;
  abstract loadCashClose(shiftId: string): Observable<CashCloseRead>;

  /**
   * Stale-while-revalidate read of the drawer position for the open shift.
   * A resident position is rendered immediately and revalidated in background;
   * when no shift is open there is nothing to fetch and the read is satisfied.
   */
  abstract ensureCashPosition(
    options?: ResidentReadOptions
  ): ResidentRead<CashPositionRead | null>;

  /** Unconditional refresh from the server (explicit user action / mutation). */
  abstract refreshCashPosition(): Promise<CashPositionRead | null>;
  abstract closeShift(
    shiftId: string,
    observedCash: string,
    currency: string,
    idempotencyKey: string
  ): Promise<CashCloseRead>;
  abstract createMovement(
    type: 'CASH_IN' | 'PAYOUT' | 'CASH_DROP',
    amount: string,
    reason: string,
    idempotencyKey?: string
  ): Promise<CashMovement>;
  abstract reverseMovement(
    movementId: string,
    reason: string,
    idempotencyKey?: string
  ): Promise<CashMovement>;
}
