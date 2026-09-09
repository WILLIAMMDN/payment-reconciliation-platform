import { PaymentMethod } from '../../payments/domain/payment.model';
import { DifferenceStatus, formatExactMoneyDisplay, parseExactMoneyToBigInt } from '../../../shared/domain/money';
import {
  CashCloseRead,
  CashCloseRequest,
  CashCloseStatus,
  CashMovementReversalBreakdown,
  CashPositionRead,
} from '../data-access/cash-close-http.models';

export type {
  CashCloseRead,
  CashCloseRequest,
  CashCloseStatus,
  CashMovementReversalBreakdown,
  CashPositionRead,
};

export type CashDifferencePresentation = 'BALANCED' | 'SHORTAGE' | 'OVERAGE';

export interface DifferencePresentationResult {
  readonly presentation: CashDifferencePresentation;
  readonly label: string;
  readonly isBalanced: boolean;
}

/**
 * Derives user-facing presentation for a signed difference decimal string.
 * Status remains strictly BALANCED or DIFFERENCE (never persisted as SHORTAGE or OVERAGE).
 */
export function getDifferencePresentation(
  differenceAmount: string,
  currency: string = 'PEN'
): DifferencePresentationResult {
  const diffBigInt = parseExactMoneyToBigInt(differenceAmount);
  if (diffBigInt === 0n) {
    return {
      presentation: 'BALANCED',
      label: 'Caja cuadrada',
      isBalanced: true,
    };
  }

  const absAmount = diffBigInt < 0n
    ? differenceAmount.startsWith('-') ? differenceAmount.slice(1) : differenceAmount
    : differenceAmount;
  const formatted = formatExactMoneyDisplay(absAmount, currency);

  if (diffBigInt < 0n) {
    return {
      presentation: 'SHORTAGE',
      label: `Faltante ${formatted}`,
      isBalanced: false,
    };
  }

  return {
    presentation: 'OVERAGE',
    label: `Sobrante ${formatted}`,
    isBalanced: false,
  };
}

export type RealCashMovementType = 'CASH_IN' | 'PAYOUT' | 'CASH_DROP' | 'REVERSAL';
export type LegacyCashMovementType = 'INITIAL' | 'SALE' | 'INFLOW' | 'OUTFLOW';
export type CashMovementType = RealCashMovementType | LegacyCashMovementType;

export interface CashMovement {
  readonly id: string;
  readonly type: CashMovementType;
  readonly amount: string; // Canonical exact decimal string e.g. "50.00" (ADR-004)
  readonly amountString: string; // Compatibility alias
  readonly currency: string;
  readonly reason?: string;
  readonly description: string;
  readonly reverses_cash_movement_id?: string | null;
  readonly createdAt: string;
  /** @deprecated Legacy mock helper only; never an authority for real financial paths */
  readonly amountMinor?: number;
}

export interface CashPosition {
  readonly initialCashMinor: number;
  readonly cashSalesMinor: number;
  readonly cashInflowsMinor: number;
  readonly cashOutflowsMinor: number;
  readonly expectedCashMinor: number;
  readonly digitalTotals: Record<PaymentMethod, number>;
  readonly totalDigitalMinor: number;
}

export interface CashClose {
  readonly id: string;
  readonly closedAt: string;
  readonly cashierName: string;
  readonly initialCashMinor: number;
  readonly cashSalesMinor: number;
  readonly cashInflowsMinor: number;
  readonly cashOutflowsMinor: number;
  readonly expectedCashMinor: number;
  readonly countedCashMinor: number;
  readonly differenceMinor: number;
  readonly differenceStatus: DifferenceStatus;
  readonly digitalTotals: Record<PaymentMethod, number>;
  readonly totalDigitalMinor: number;
  readonly totalSalesCount: number;
  readonly totalSalesAmountMinor: number;
  readonly notes?: string;
}

export interface CashCloseInput {
  readonly countedCashMinor: number;
  readonly notes?: string;
  readonly cashierName?: string;
}
