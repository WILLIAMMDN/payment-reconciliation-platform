/**
 * HTTP models for Cash Position and Cash Close.
 * Strictly mirrors OpenAPI contract at /api/v1/shifts/{shift_id}/cash-position and /api/v1/shifts/{shift_id}/close.
 *
 * Invariant: All money values are exact decimal strings matching ^[0-9]+\.[0-9]{2}$
 * (or signed ^-?[0-9]+\.[0-9]{2}$ for difference_amount). Numbers/floats are forbidden.
 */

export interface CashMovementReversalBreakdown {
  readonly cash_in: string;
  readonly payout: string;
  readonly cash_drop: string;
}

export interface CashPositionRead {
  readonly shift_id: string;
  readonly currency: string;
  readonly opening_cash: string;
  readonly cash_payments: string;
  readonly cash_in: string;
  readonly payout: string;
  readonly cash_drop: string;
  readonly reversals: CashMovementReversalBreakdown;
  readonly expected_cash: string;
  readonly calculated_at: string;
}

export interface CashCloseRequest {
  readonly observed_cash: string;
  readonly currency: string;
}

export type CashCloseStatus = 'BALANCED' | 'DIFFERENCE';

export interface CashCloseRead {
  readonly id: string;
  readonly business_id: string;
  readonly shift_id: string;
  readonly currency: string;
  readonly opening_cash: string;
  readonly cash_payments: string;
  readonly net_cash_in: string;
  readonly net_payouts: string;
  readonly net_cash_drops: string;
  readonly cash_refunds: string;
  readonly expected_cash: string;
  readonly observed_cash: string;
  readonly difference_amount: string;
  readonly status: CashCloseStatus;
  readonly closed_by_user_id: string;
  readonly closed_at: string;
}
