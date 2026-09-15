/**
 * Domain definitions for payments.
 * Invariant: Manual cash payments are marked as RECORDED / REGISTERED.
 * They are NEVER CONFIRMED without authoritative bank evidence.
 */

export type PaymentMethod = 'CASH' | 'YAPE' | 'PLIN' | 'BANK_TRANSFER';

export type PaymentStatus = 'RECORDED' | 'REGISTERED' | 'PENDING';

export interface Payment {
  readonly id: string;
  readonly amount: string; // Canonical exact decimal string e.g. "150.50" (ADR-004)
  readonly amountString: string; // Compatibility alias
  readonly currency: string;
  readonly method: PaymentMethod;
  readonly status: PaymentStatus;
  readonly createdAt: string;
  readonly occurredAt?: string;
  readonly shiftId?: string | null;
  readonly createdByUserId?: string;
  readonly duplicateStatus?: string;
  readonly saleId?: string;
  readonly saleNumber?: string;
  readonly origin?: 'QADRA_SALE' | 'QUICK_CAPTURE' | 'EXTERNAL_SYSTEM';
  readonly operationCode?: string;
  readonly evidenceStatus?: string;
  readonly syncStatus?: string;
  readonly reference?: string;
  readonly note?: string;
  /** @deprecated Legacy mock helper only; never an authority for real financial paths */
  readonly amountMinor?: number;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  BANK_TRANSFER: 'Transferencia',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  RECORDED: 'Registrado',
  REGISTERED: 'Registrado',
  PENDING: 'Pendiente',
};

export function isDigitalMethod(method: PaymentMethod): boolean {
  return method !== 'CASH';
}
