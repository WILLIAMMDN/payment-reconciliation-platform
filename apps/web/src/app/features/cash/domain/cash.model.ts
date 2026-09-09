import { PaymentMethod } from '../../payments/domain/payment.model';
import { DifferenceStatus } from '../../../shared/domain/money';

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
