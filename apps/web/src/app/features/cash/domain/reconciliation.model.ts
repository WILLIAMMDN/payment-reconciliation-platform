import {
  ReconciliationAnomalyRead,
  ReconciliationAnomalyType,
} from '../data-access/reconciliation-http.models';

/**
 * Friendly Spanish title mapping for all canonical anomaly types.
 * Strictly non-accusatory; never asserts fraud.
 */
export const ANOMALY_TITLE_MAP: Record<ReconciliationAnomalyType, string> = {
  SALE_WITHOUT_PAYMENT: 'Venta sin pago completo',
  PAYMENT_WITHOUT_SALE: 'Pago sin venta asociada',
  POSSIBLE_DUPLICATE_PAYMENT: 'Posible pago duplicado',
  CONFIRMED_DUPLICATE_PAYMENT: 'Pago marcado como duplicado',
  PAYMENT_AMOUNT_MISMATCH: 'Diferencia en el monto',
  DECLARED_METHOD_MISMATCH: 'El medio de pago no coincide',
};

/**
 * Friendly method names dictionary.
 */
export const PAYMENT_METHOD_LABEL_MAP: Record<string, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  BANK_TRANSFER: 'Transferencia bancaria',
};

/**
 * Friendly candidate duplicate signal translations matching backend VS02-005.
 */
export const DUPLICATE_SIGNAL_LABEL_MAP: Record<string, string> = {
  IDENTICAL_EVIDENCE_SHA: 'Mismo comprobante',
  SAME_OPERATION_CODE: 'Mismo código de operación',
  SAME_AMOUNT: 'Mismo monto',
  SAME_METHOD: 'Mismo medio de pago',
  SAME_CURRENCY: 'Misma moneda',
  NEAR_OCCURRED_AT: 'Hora cercana',
  SAME_RECIPIENT: 'Mismo destinatario',
};

/**
 * Friendly source translation.
 */
export const SOURCE_LABEL_MAP: Record<string, string> = {
  HUMAN_REVIEW: 'Revisión manual de comprobante',
  OCR: 'Lectura automática (OCR)',
};

/**
 * Format exact decimal string to display representation: "S/ 100.00".
 * STRICT INVARIANT: Pure string formatting. No Number(amount) or parseFloat(amount).
 * Accepts strings like "100.0000", "50.00", "-10.0000", "0.0000".
 */
export function formatReconciliationMoneyDisplay(
  amount: string | null | undefined,
  currency: string = 'PEN'
): string {
  if (amount === null || amount === undefined) {
    return '';
  }
  const trimmed = amount.trim();
  if (!trimmed) {
    return '';
  }

  const match = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(trimmed);
  if (!match) {
    // If not matching decimal format, return clean fallback with currency
    const symbol = currency === 'PEN' ? 'S/' : currency;
    return `${symbol} ${trimmed}`;
  }

  const isNeg = match[1] === '-';
  const intPart = match[2];
  const rawFrac = match[3] ?? '00';
  const displayFrac = rawFrac.padEnd(2, '0').slice(0, 2);
  const symbol = currency === 'PEN' ? 'S/' : currency;

  return `${isNeg ? '-' : ''}${symbol} ${intPart}.${displayFrac}`;
}

export interface AnomalyParsedDetails {
  readonly title: string;
  readonly explanation: string;
  readonly expectedLabel: string | null;
  readonly expectedDisplay: string | null;
  readonly observedLabel: string | null;
  readonly observedDisplay: string | null;
  readonly declaredMethod: string | null;
  readonly detectedMethod: string | null;
  readonly sourceLabel: string | null;
  readonly signals: readonly string[];
  readonly evidenceId: string | null;
  readonly saleId: string | null;
  readonly paymentId: string | null;
  readonly relatedPaymentId: string | null;
  readonly isResolved: boolean;
  readonly resolutionReason: string | null;
  readonly resolvedAt: string | null;
  readonly resolvedByMembershipId: string | null;
}

/**
 * Safely parse anomaly read model into friendly, explainable presentation attributes.
 * Never leaks raw technical JSON, evidence payloads or internal IDs.
 */
export function parseAnomalyForDisplay(
  anomaly: ReconciliationAnomalyRead
): AnomalyParsedDetails {
  let title = ANOMALY_TITLE_MAP[anomaly.type] ?? 'Situación para revisión';
  const currency = anomaly.currency ?? 'PEN';
  const details = anomaly.details ?? {};
  const reasonCode = typeof details['reason_code'] === 'string' ? details['reason_code'] : '';

  let explanation = '';
  let expectedLabel: string | null = null;
  let expectedDisplay: string | null = null;
  let observedLabel: string | null = null;
  let observedDisplay: string | null = null;
  let declaredMethod: string | null = null;
  let detectedMethod: string | null = null;
  let sourceLabel: string | null = null;
  const signals: string[] = [];

  // Extract navigation IDs
  const evidenceId =
    typeof details['evidence_id'] === 'string' ? details['evidence_id'] : null;
  const saleId = anomaly.sale_id;
  const paymentId = anomaly.payment_id;
  const relatedPaymentId = anomaly.related_payment_id;

  // Extract source safely without leaking technical codes
  const rawSource =
    typeof details['source'] === 'string'
      ? details['source']
      : typeof details['detected_method_source'] === 'string'
        ? details['detected_method_source']
        : null;
  if (rawSource && SOURCE_LABEL_MAP[rawSource]) {
    sourceLabel = SOURCE_LABEL_MAP[rawSource];
  }

  // Extract duplicate signals using real backend vocabulary (omit unknown codes)
  if (Array.isArray(details['signals'])) {
    for (const sig of details['signals']) {
      if (typeof sig === 'string') {
        const friendlySignal = DUPLICATE_SIGNAL_LABEL_MAP[sig];
        if (friendlySignal) {
          signals.push(friendlySignal);
        }
      }
    }
  }

  // Handle specific anomaly type presentation
  switch (anomaly.type) {
    case 'SALE_WITHOUT_PAYMENT':
      explanation = 'La venta registrada en caja no cuenta con un pago completo asignado.';
      expectedLabel = 'Esperado por venta';
      expectedDisplay = formatReconciliationMoneyDisplay(anomaly.expected_amount, currency);
      observedLabel = 'Pago registrado';
      observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);
      break;

    case 'PAYMENT_AMOUNT_MISMATCH':
      if (reasonCode === 'ALLOCATED_TOTAL_DIFFERS') {
        title = 'Diferencia en el monto de la venta';
        explanation = 'El total asignado a la venta no coincide con el total de la venta.';
        expectedLabel = 'Total de la venta';
        expectedDisplay = formatReconciliationMoneyDisplay(anomaly.expected_amount, currency);
        observedLabel = 'Total asignado';
        observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);
      } else {
        title = 'Diferencia en el monto';
        explanation = 'El monto registrado no coincide con el monto esperado.';
        expectedLabel = 'Monto esperado';
        expectedDisplay = formatReconciliationMoneyDisplay(anomaly.expected_amount, currency);
        observedLabel = 'Monto registrado';
        observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);
      }
      break;

    case 'DECLARED_METHOD_MISMATCH': {
      explanation = 'El medio de pago registrado difiere del detectado en el comprobante adjunto.';
      observedLabel = 'Monto de la operación';
      observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);

      // Parse method from reason code: DECLARED_{X}_DETECTED_{Y}
      const methodMatch = /^DECLARED_([A-Z_]+)_DETECTED_([A-Z_]+)$/.exec(reasonCode);
      if (methodMatch) {
        declaredMethod = PAYMENT_METHOD_LABEL_MAP[methodMatch[1]] ?? methodMatch[1];
        detectedMethod = PAYMENT_METHOD_LABEL_MAP[methodMatch[2]] ?? methodMatch[2];
      }
      break;
    }

    case 'POSSIBLE_DUPLICATE_PAYMENT':
      explanation =
        'Existe otra operación con importe y características similares registrada en el turno. Requiere verificación para descartar duplicidad.';
      observedLabel = 'Monto del pago';
      observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);
      break;

    case 'CONFIRMED_DUPLICATE_PAYMENT':
      explanation = 'Este pago fue identificado y marcado como duplicado en el sistema.';
      observedLabel = 'Monto del pago';
      observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);
      break;

    case 'PAYMENT_WITHOUT_SALE':
      explanation = 'Se registró un pago que no se encuentra vinculado a ninguna venta de este turno.';
      observedLabel = 'Monto del pago';
      observedDisplay = formatReconciliationMoneyDisplay(anomaly.observed_amount, currency);
      break;
  }

  const isResolved = anomaly.status === 'RESOLVED' || Boolean(anomaly.resolution);
  const resolutionReason = anomaly.resolution?.reason ?? null;
  const resolvedAt = anomaly.resolution?.resolved_at ?? null;
  const resolvedByMembershipId = anomaly.resolution?.resolved_by_membership_id ?? null;

  return {
    title,
    explanation,
    expectedLabel,
    expectedDisplay,
    observedLabel,
    observedDisplay,
    declaredMethod,
    detectedMethod,
    sourceLabel,
    signals,
    evidenceId,
    saleId,
    paymentId,
    relatedPaymentId,
    isResolved,
    resolutionReason,
    resolvedAt,
    resolvedByMembershipId,
  };
}
