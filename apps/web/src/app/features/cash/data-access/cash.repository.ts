import { Signal } from '@angular/core';
import { Observable } from 'rxjs';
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
