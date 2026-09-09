export type SaleStatus = 'RECORDED';

export interface SaleCreateRequest {
  readonly branch_id: string;
  readonly register_id: string;
  readonly shift_id: string;
  readonly sale_number: string;
  readonly total_amount: string; // Exact decimal string e.g. "150.50"
  readonly currency: string; // ISO 4217 e.g. "PEN"
}

export interface SaleRead {
  readonly id: string;
  readonly business_id: string;
  readonly branch_id: string;
  readonly register_id: string;
  readonly shift_id: string;
  readonly created_by_user_id: string;
  readonly sale_number: string;
  readonly total_amount: string;
  readonly currency: string;
  readonly status: SaleStatus;
  readonly occurred_at: string;
  readonly created_at: string;
}
