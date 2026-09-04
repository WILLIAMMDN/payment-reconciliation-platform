import { PaymentMethod } from '../../payments/domain/payment.model';
import { DifferenceStatus } from '../../../shared/domain/money';

export type CashMovementType = 'INITIAL' | 'SALE' | 'INFLOW' | 'OUTFLOW';

export interface CashMovement {
  readonly id: string;
  readonly type: CashMovementType;
  readonly amountMinor: number;
  readonly description: string;
  readonly createdAt: string;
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
