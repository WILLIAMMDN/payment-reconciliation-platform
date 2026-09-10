import { EvidenceStatus } from '../data-access/payments-http.models';

export type ConfidenceLevel = 'Alta' | 'Media' | 'Baja';

/**
 * Pure presentation threshold:
 * >= 85: Alta
 * >= 60 and < 85: Media
 * < 60: Baja
 */
export function getConfidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= 85) {
    return 'Alta';
  }
  if (confidence >= 60) {
    return 'Media';
  }
  return 'Baja';
}

/**
 * Formats confidence with text and percentage, e.g. "Alta · 92%"
 */
export function formatConfidence(confidence: number): string {
  const level = getConfidenceLevel(confidence);
  return `${level} · ${confidence}%`;
}

/**
 * Human-readable, safe status labels for PaymentEvidence lifecycle.
 */
export const EVIDENCE_STATUS_LABELS: Record<EvidenceStatus, string> = {
  UPLOADED: 'Comprobante recibido',
  PROCESSING: 'Analizando comprobante...',
  EXTRACTED: 'Comprobante analizado',
  FAILED: 'No pudimos leer este comprobante',
  REVIEWED: 'Comprobante revisado',
};

export function getEvidenceStatusLabel(status: EvidenceStatus): string {
  return EVIDENCE_STATUS_LABELS[status] ?? 'Estado desconocido';
}

/**
 * Maps raw backend error codes into user-friendly safe messages.
 * Invariant: Never display raw technical codes or stack traces to end users.
 */
export function getSafeExtractionErrorMessage(errorCode: string | null | undefined): string {
  if (!errorCode) {
    return 'No pudimos analizar el comprobante en este momento.';
  }

  switch (errorCode) {
    case 'OCR_NO_TEXT':
      return 'No encontramos texto legible en la imagen.';
    case 'OCR_TIMEOUT':
    case 'OCR_ENGINE_ERROR':
    case 'OCR_ENGINE_UNAVAILABLE':
      return 'No pudimos analizar el comprobante en este momento.';
    case 'STORAGE_HASH_MISMATCH':
    case 'STORAGE_OBJECT_NOT_FOUND':
    case 'INVALID_FINAL_STORAGE_KEY':
      return 'No pudimos validar el archivo del comprobante.';
    default:
      return 'No pudimos analizar el comprobante en este momento.';
  }
}

export const OCR_DISCLAIMER_COPY =
  'Es una estimación de lectura del comprobante, no una confirmación del pago.';

export const OCR_TIMEOUT_COPY = 'No terminó de analizarse todavía.';

export const OCR_OFFLINE_COPY =
  'Sin conexión. Volveremos a consultar el análisis cuando tengas conexión.';

export const OCR_LOAD_ERROR_COPY =
  'El análisis terminó, pero no pudimos cargar el resultado.';

export const OCR_ORIGINAL_READ_COPY = 'Lectura OCR original';
