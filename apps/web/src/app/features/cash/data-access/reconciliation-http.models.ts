/**
 * Strict wire models matching backend reconciliation schemas.
 * (RECONCILIATION-API-CONTRACT.md / schemas.py)
 */

export type ReconciliationAnomalyType =
  | 'SALE_WITHOUT_PAYMENT'
  | 'PAYMENT_WITHOUT_SALE'
  | 'POSSIBLE_DUPLICATE_PAYMENT'
  | 'CONFIRMED_DUPLICATE_PAYMENT'
  | 'PAYMENT_AMOUNT_MISMATCH'
  | 'DECLARED_METHOD_MISMATCH';

export type ReconciliationAnomalyStatus = 'OPEN' | 'RESOLVED' | 'IGNORED';

export type ReconciliationRunStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface ReconciliationSummaryRead {
  readonly total_open_anomalies: number;
  readonly counts_by_type: Record<ReconciliationAnomalyType, number>;
  readonly cash_close_difference: string | null;
}

export interface ReconciliationRunRead {
  readonly id: string;
  readonly business_id: string;
  readonly shift_id: string;
  readonly status: ReconciliationRunStatus;
  readonly started_at: string;
  readonly completed_at: string | null;
  readonly created_by_user_id: string;
  readonly created_at: string;
  readonly summary: ReconciliationSummaryRead;
}

export interface AnomalyResolutionRead {
  readonly id: string;
  readonly reason: string;
  readonly resolved_by_user_id: string;
  readonly resolved_at: string;
}

export interface AnomalyResolutionCreate {
  readonly reason: string;
}

export interface AnomalyResolutionResponse {
  readonly id: string;
  readonly business_id: string;
  readonly shift_id: string;
  readonly reconciliation_run_id: string;
  readonly anomaly_id: string;
  readonly resolved_by_user_id: string;
  readonly reason: string;
  readonly resolved_at: string;
  readonly created_at: string;
}

export interface ReconciliationAnomalyRead {
  readonly id: string;
  readonly type: ReconciliationAnomalyType;
  readonly status: ReconciliationAnomalyStatus;
  readonly sale_id: string | null;
  readonly payment_id: string | null;
  readonly related_payment_id: string | null;
  readonly expected_amount: string | null;
  readonly observed_amount: string | null;
  readonly currency: string | null;
  readonly details: Record<string, unknown>;
  readonly created_at: string;
  readonly resolution?: AnomalyResolutionRead | null;
}

export interface ShiftAnomaliesRead {
  readonly reconciliation_run_id: string;
  readonly shift_id: string;
  readonly summary: ReconciliationSummaryRead;
  readonly anomalies: readonly ReconciliationAnomalyRead[];
}
