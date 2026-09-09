export type CashMovementType = 'CASH_IN' | 'PAYOUT' | 'CASH_DROP' | 'REVERSAL';

export interface CashMovementCreateRequest {
  readonly shift_id: string;
  readonly type: 'CASH_IN' | 'PAYOUT' | 'CASH_DROP';
  readonly amount: string; // Exact decimal string e.g. "50.00"
  readonly currency: string; // ISO 4217 e.g. "PEN"
  readonly reason: string; // Mandatory non-blank reason
}

export interface CashMovementReversalRequest {
  readonly reason: string; // Mandatory non-blank reason
}

export interface CashMovementRead {
  readonly id: string;
  readonly business_id: string;
  readonly shift_id: string;
  readonly type: CashMovementType;
  readonly amount: string;
  readonly currency: string;
  readonly reason: string;
  readonly reverses_cash_movement_id: string | null;
  readonly created_by_user_id: string;
  readonly occurred_at: string;
  readonly created_at: string;
}
