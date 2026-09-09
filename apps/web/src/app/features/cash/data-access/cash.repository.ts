import { Signal } from '@angular/core';
import { CashClose, CashCloseInput, CashMovement, CashPosition } from '../domain/cash.model';

/**
 * Abstract repository port for Cash management and closing.
 */
export abstract class CashRepository {
  abstract getCashPosition(): Signal<CashPosition>;
  abstract getCashMovements(): Signal<readonly CashMovement[]>;
  abstract getActiveClose(): Signal<CashClose | null>;
  abstract performCashClose(input: CashCloseInput): Promise<CashClose>;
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
