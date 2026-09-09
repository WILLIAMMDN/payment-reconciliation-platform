export type PaymentMethod = 'CASH';
export type PaymentVerificationStatus = 'RECORDED';

export interface CashPaymentCreateRequest {
  readonly sale_id: string;
  readonly method: 'CASH';
  readonly amount: string; // Exact decimal string equal to sale total e.g. "150.50"
  readonly currency: string; // ISO 4217 e.g. "PEN"
}

export interface PaymentAllocationRead {
  readonly payment_id: string;
  readonly sale_id: string;
  readonly allocated_amount: string;
  readonly currency: string;
}

export interface CashPaymentRead {
  readonly id: string;
  readonly business_id: string;
  readonly shift_id: string;
  readonly created_by_user_id: string;
  readonly method: 'CASH';
  readonly amount: string;
  readonly currency: string;
  readonly verification_status: PaymentVerificationStatus;
  readonly occurred_at: string;
  readonly created_at: string;
  readonly allocation: PaymentAllocationRead;
}
