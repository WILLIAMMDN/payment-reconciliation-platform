import { PaymentMethod } from '../../payments/domain/payment.model';

export type SaleStatus = 'RECORDED';

export interface Sale {
  readonly id: string;
  readonly saleNumber: string;
  readonly amountMinor: number;
  readonly totalAmount: string; // Exact decimal string e.g. "150.50"
  readonly currency: string;
  readonly primaryPaymentMethod: PaymentMethod;
  readonly paymentIds: readonly string[];
  readonly cashierName: string;
  readonly status: SaleStatus;
  readonly createdAt: string;
  readonly customerNote?: string;
}

export interface CreateSaleDto {
  readonly amountMinor: number;
  readonly totalAmount?: string;
  readonly paymentMethod: PaymentMethod;
  readonly cashierName?: string;
  readonly customerNote?: string;
  readonly reference?: string;
  readonly saleNumber?: string;
}
