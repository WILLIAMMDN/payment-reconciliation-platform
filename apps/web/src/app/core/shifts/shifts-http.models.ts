export type ShiftStatus = 'OPEN' | 'CLOSED';

export interface OpenShiftRequest {
  readonly register_id: string;
  readonly opening_cash: string;
}

export interface ShiftRead {
  readonly id: string;
  readonly business_id: string;
  readonly register_id: string;
  readonly opened_by_user_id: string;
  readonly closed_by_user_id: string | null;
  readonly opened_at: string;
  readonly closed_at: string | null;
  readonly opening_cash: string;
  readonly currency: string;
  readonly status: ShiftStatus;
  readonly created_at: string;
  readonly updated_at: string;
}
