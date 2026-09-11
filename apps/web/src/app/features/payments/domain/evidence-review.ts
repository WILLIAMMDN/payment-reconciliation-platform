import {
  EvidenceReviewCorrections,
  EvidenceStatus,
  ReviewFieldSource,
} from '../data-access/payments-http.models';

export const REVIEWABLE_FIELD_KEYS = [
  'payment_method',
  'amount',
  'currency',
  'operation_code',
  'recipient',
  'occurred_at',
] as const;

export type ReviewableFieldKey = (typeof REVIEWABLE_FIELD_KEYS)[number];

export const FIELD_LABELS: Record<ReviewableFieldKey, string> = {
  payment_method: 'Método',
  amount: 'Monto',
  currency: 'Moneda',
  operation_code: 'Código de operación',
  recipient: 'Destinatario',
  occurred_at: 'Fecha y hora',
};

export const REVIEWABLE_OCR_FAILURES = new Set<string>([
  'OCR_NO_TEXT',
  'OCR_TIMEOUT',
  'OCR_ENGINE_ERROR',
  'OCR_ENGINE_UNAVAILABLE',
]);

export const INTEGRITY_FAILURES = new Set<string>([
  'STORAGE_HASH_MISMATCH',
  'INVALID_FINAL_STORAGE_KEY',
  'STORAGE_OBJECT_NOT_FOUND',
]);

export function isReviewEligible(
  evidenceStatus: EvidenceStatus,
  errorCode?: string | null
): boolean {
  if (evidenceStatus === 'EXTRACTED' || evidenceStatus === 'REVIEWED') {
    return true;
  }
  if (evidenceStatus === 'FAILED' && errorCode && REVIEWABLE_OCR_FAILURES.has(errorCode)) {
    return true;
  }
  return false;
}

export function isIntegrityFailure(errorCode?: string | null): boolean {
  return !!errorCode && INTEGRITY_FAILURES.has(errorCode);
}

export function getFieldSourceLabel(source: ReviewFieldSource): string {
  return source === 'HUMAN_REVIEW' ? 'Revisado' : 'OCR';
}

export interface FormFieldState {
  initialValue: string | null;
  currentValue: string | null;
  isExplicitlyCleared: boolean;
}

/**
 * Builds partial corrections payload according to the backend contract:
 * - Unchanged fields are OMITTED (absent keys preserve previous effective value).
 * - Modified fields are included with their string value.
 * - Explicitly cleared fields are included with explicit null.
 */
export function buildPartialCorrections(
  formState: Record<ReviewableFieldKey, FormFieldState>
): EvidenceReviewCorrections {
  const corrections: Record<string, string | null> = {};

  for (const key of REVIEWABLE_FIELD_KEYS) {
    const field = formState[key];
    if (!field) continue;

    if (field.isExplicitlyCleared) {
      corrections[key] = null;
    } else if (field.currentValue !== field.initialValue) {
      const trimmed = field.currentValue?.trim() ?? '';
      if (trimmed.length > 0) {
        corrections[key] = trimmed;
      } else if (field.initialValue !== null) {
        corrections[key] = null;
      }
    }
  }

  return corrections as EvidenceReviewCorrections;
}

export const EXACT_AMOUNT_REGEX = /^[0-9]+\.[0-9]{2}$/;

/**
 * Validates monetary amount as an exact decimal string matching ^[0-9]+\.[0-9]{2}$.
 * INVARIANT: Never use Number() or parseFloat() for financial validation.
 */
export function validateExactAmount(amount: string | null | undefined): boolean {
  if (!amount) return false;
  return EXACT_AMOUNT_REGEX.test(amount.trim());
}

/**
 * Validates review reason text according to backend constraints:
 * - 1 to 500 characters
 * - No HTML markup (< or >)
 * - No control characters
 */
export function validateReviewReason(reason: string): { valid: boolean; error?: string } {
  const trimmed = reason.trim();
  if (!trimmed) {
    return { valid: false, error: 'El motivo de la revisión es obligatorio.' };
  }
  if (trimmed.length > 500) {
    return { valid: false, error: 'El motivo no puede exceder los 500 caracteres.' };
  }
  if (trimmed.includes('<') || trimmed.includes('>')) {
    return { valid: false, error: 'El motivo no puede contener caracteres HTML (< o >).' };
  }
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)) {
      return { valid: false, error: 'El motivo contiene caracteres de control no permitidos.' };
    }
  }
  return { valid: true };
}

export const PROHIBITED_FINANCIAL_TERMS = [
  'pago confirmado',
  'yape confirmado',
  'plin confirmado',
  'fondos recibidos',
  'banco verificó',
  'pago verificado',
] as const;

export function containsProhibitedFinancialCopy(text: string): boolean {
  const normalized = text.toLowerCase();
  return PROHIBITED_FINANCIAL_TERMS.some((term) => normalized.includes(term));
}

export const REVIEW_COPIES = {
  REVIEW_CTA: 'Revisar datos',
  MANUAL_REVIEW_CTA: 'Revisar manualmente',
  VIEW_REVIEW_CTA: 'Ver revisión',
  REVIEWED_TITLE: 'Comprobante revisado',
  REVIEW_SAVED: 'Revisión guardada',
  OFFLINE_BLOCK_COPY:
    'Sin conexión. Tus cambios siguen aquí, pero necesitas conexión para guardar.',
  OFFLINE_VIEW_INTENT_COPY:
    'Sin conexión. Se requiere conexión a internet para ver el comprobante.',
  EXPIRED_URL_COPY: 'El enlace del comprobante expiró.',
  RELOAD_EVIDENCE_CTA: 'Volver a cargar comprobante',
  NOT_ALLOWED_COPY: 'Este comprobante no permite revisión manual.',
  REASON_PLACEHOLDER: 'Describe brevemente qué verificaste o corregiste.',
  CLEAR_FIELD_CTA: 'Quitar valor',
  RESTORE_FIELD_CTA: 'Restablecer valor',
  REVIEWS_LOAD_ERROR: 'No pudimos cargar los datos revisados.',
  EXTRACTION_LOAD_ERROR: 'No pudimos cargar la extracción original del comprobante.',
  AUTHORITATIVE_LOAD_ERROR:
    'No se puede guardar la revisión porque no se pudo cargar la información autoritativa.',
  RETRY_CTA: 'Reintentar',
  REFRESH_FAILED_AFTER_SAVE: 'La revisión se guardó, pero no pudimos actualizar los datos.',
  RELOAD_DATA_CTA: 'Volver a cargar datos',
} as const;

