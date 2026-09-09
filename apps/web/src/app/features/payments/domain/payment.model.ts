/**
 * Domain definitions for payments.
 * Invariant: Manual cash payments are marked as RECORDED / REGISTERED.
 * They are NEVER CONFIRMED without authoritative bank evidence.
 */

export type PaymentMethod = 'CASH' | 'YAPE' | 'PLIN' | 'BANK_TRANSFER' | 'CARD';

export type PaymentStatus = 'RECORDED' | 'REGISTERED' | 'PENDING';

export interface Payment {
  readonly id: string;
  readonly saleId: string;
  readonly saleNumber: string;
  readonly amountMinor: number;
  readonly amountString?: string;
  readonly currency?: string;
  readonly method: PaymentMethod;
  readonly status: PaymentStatus;
  readonly createdAt: string;
  readonly reference?: string;
  readonly note?: string;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  BANK_TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  RECORDED: 'Registrado',
  REGISTERED: 'Registrado',
  PENDING: 'Pendiente',
};

export function isDigitalMethod(method: PaymentMethod): boolean {
  return method !== 'CASH';
}
