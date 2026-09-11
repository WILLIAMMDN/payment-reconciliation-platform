import { PaymentMethod } from '../../payments/domain/payment.model';

export type SaleStatus = 'RECORDED';

export interface Sale {
  readonly id: string;
  readonly saleNumber: string;
  readonly totalAmount: string; // Canonical exact decimal string e.g. "150.50" (ADR-004)
  readonly currency: string;
  readonly status: SaleStatus;
  readonly createdAt: string;
  readonly occurredAt?: string;
  readonly branchId?: string;
  readonly registerId?: string;
  readonly shiftId?: string;
  readonly createdByUserId?: string;
  readonly primaryPaymentMethod?: PaymentMethod | null;
  readonly paymentIds?: readonly string[];
  readonly cashierName?: string | null;
  readonly customerNote?: string;
  /** @deprecated Legacy mock helper only; never an authority for real financial records */
  readonly amountMinor?: number;
}

export interface CreateSaleDto {
  readonly totalAmount?: string; // Canonical exact decimal string e.g. "150.50"
  readonly paymentMethod: PaymentMethod;
  readonly cashierName?: string;
  readonly customerNote?: string;
  readonly reference?: string;
  readonly saleNumber?: string;
  /** @deprecated Legacy mock helper only */
  readonly amountMinor?: number;
}
