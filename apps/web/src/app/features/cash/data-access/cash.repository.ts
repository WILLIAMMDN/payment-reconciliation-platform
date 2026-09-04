import { Signal } from '@angular/core';
import { CashClose, CashCloseInput, CashMovement, CashPosition } from '../domain/cash.model';

/**
 * Abstract repository port for Cash management and closing.
 * PRODUCT-002 will substitute this with an HttpCashRepository.
 */
export abstract class CashRepository {
  abstract getCashPosition(): Signal<CashPosition>;
  abstract getCashMovements(): Signal<readonly CashMovement[]>;
  abstract getActiveClose(): Signal<CashClose | null>;
  abstract performCashClose(input: CashCloseInput): Promise<CashClose>;
}
