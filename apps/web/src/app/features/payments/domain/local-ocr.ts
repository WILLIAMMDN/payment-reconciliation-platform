export const LOCAL_OCR_FIELD_KEYS = [
  'payment_method',
  'amount',
  'currency',
  'operation_code',
  'recipient',
  'occurred_at',
] as const;

export type LocalOcrFieldKey = (typeof LOCAL_OCR_FIELD_KEYS)[number];
export type LocalPaymentMethod = 'YAPE' | 'PLIN' | 'BANK_TRANSFER';
export type LocalCurrency = 'PEN' | 'USD';

export interface LocalOcrField<T extends string = string> {
  readonly value: T;
  readonly confidence: number;
}

export interface LocalOcrSuggestion {
  readonly payment_method: LocalOcrField<LocalPaymentMethod> | null;
  readonly amount: LocalOcrField | null;
  readonly currency: LocalOcrField<LocalCurrency> | null;
  readonly operation_code: LocalOcrField | null;
  readonly recipient: LocalOcrField | null;
  readonly occurred_at: LocalOcrField | null;
  readonly overallConfidence: number;
  readonly hasCriticalGaps: boolean;
}

const MONTHS: Readonly<Record<string, string>> = {
  ene: '01',
  enero: '01',
  feb: '02',
  febrero: '02',
  mar: '03',
  marzo: '03',
  abr: '04',
  abril: '04',
  may: '05',
  mayo: '05',
  jun: '06',
  junio: '06',
  jul: '07',
  julio: '07',
  ago: '08',
  agosto: '08',
  sep: '09',
  sept: '09',
  septiembre: '09',
  oct: '10',
  octubre: '10',
  nov: '11',
  noviembre: '11',
  dic: '12',
  diciembre: '12',
};

function searchable(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function classifyMethod(text: string): LocalOcrField<LocalPaymentMethod> | null {
  const normalized = searchable(text);
  const candidates: Array<LocalOcrField<LocalPaymentMethod> & { readonly score: number }> = [];

  if (/\byape(?:aste|o)?\b/.test(normalized)) {
    candidates.push({ value: 'YAPE', confidence: 97, score: 3 });
  }
  if (/\bplin(?:easte)?\b/.test(normalized)) {
    candidates.push({ value: 'PLIN', confidence: 97, score: 3 });
  }
  if (
    /\b(?:constancia|comprobante)\s+de\s+transferencia\b/.test(normalized) ||
    /\btransferencia\s+(?:exitosa|realizada|interbancaria)\b/.test(normalized)
  ) {
    candidates.push({ value: 'BANK_TRANSFER', confidence: 90, score: 2 });
  }

  candidates.sort((left, right) => right.score - left.score);
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) {
    return null;
  }
  const winner = candidates[0];
  return winner ? { value: winner.value, confidence: winner.confidence } : null;
}

interface AmountCandidate {
  readonly amount: string;
  readonly currency: LocalCurrency;
  readonly confidence: number;
  readonly score: number;
}

function normalizeExactAmount(raw: string): string | null {
  const compact = raw.replace(/\s/g, '');

  // Wallet receipts such as Yape commonly render whole-sol amounts as `S/ 25`
  // instead of `S/ 25.00`. An explicit currency marker makes this safe to
  // normalize without guessing from arbitrary numbers elsewhere in the image.
  if (/^\d{1,12}$/.test(compact)) return `${compact}.00`;
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(compact)) {
    return `${compact.replace(/[.,]/g, '')}.00`;
  }

  const lastComma = compact.lastIndexOf(',');
  const lastDot = compact.lastIndexOf('.');
  const separatorIndex = Math.max(lastComma, lastDot);
  if (separatorIndex < 0 || compact.length - separatorIndex - 1 !== 2) return null;

  const whole = compact.slice(0, separatorIndex).replace(/[.,]/g, '');
  const decimals = compact.slice(separatorIndex + 1);
  if (!/^\d{1,12}$/.test(whole) || !/^\d{2}$/.test(decimals)) return null;
  return `${whole}.${decimals}`;
}

function extractAmount(text: string): AmountCandidate | null {
  const lines = text.split(/\r?\n/);
  const candidates: AmountCandidate[] = [];
  const moneyPattern = /(?:\bS\s*\/\s*\.?|\bPEN\b|\bsoles?\b|US\$|\bUSD\b|\$)\s*:?[ \t]*((?:(?:[0-9]{1,3}(?:[., ][0-9]{3})+)|[0-9]{1,12})(?:[.,][0-9]{2})?)/gi;

  for (const line of lines) {
    const normalizedLine = searchable(line);
    for (const match of line.matchAll(moneyPattern)) {
      const exactAmount = normalizeExactAmount(match[1]);
      if (!exactAmount) continue;

      const marker = match[0].slice(0, match[0].indexOf(match[1])).toUpperCase();
      const currency: LocalCurrency = marker.includes('$') || marker.includes('USD') ? 'USD' : 'PEN';
      const hasAmountLabel = /\b(?:monto|importe|total|pagaste|enviaste|transferiste)\b/.test(
        normalizedLine
      );
      const isStandaloneMoney = normalizedLine.replace(/\s/g, '').length <= match[0].replace(/\s/g, '').length + 2;
      const confidence = hasAmountLabel ? 96 : isStandaloneMoney ? 91 : 84;
      candidates.push({
        amount: exactAmount,
        currency,
        confidence,
        score: confidence,
      });
    }
  }

  candidates.sort((left, right) => right.score - left.score);
  return candidates[0] ?? null;
}

function extractOperationCode(text: string): LocalOcrField | null {
  const normalized = searchable(text);
  const match = normalized.match(
    /(?:n(?:ro|[°º])?\.?\s*(?:de\s*)?(?:operaci.n|transacci.n)|codigo\s*(?:de\s*)?(?:operaci.n|transacci.n)|operaci.n)\s*[:#-]?\s*([a-z0-9-]{5,30})/i
  );
  if (!match) return null;

  const value = match[1].toUpperCase();
  if (!/[0-9]/.test(value)) return null;
  return { value, confidence: 94 };
}

function cleanRecipient(value: string): string | null {
  const cleaned = value
    .replace(/^[\s:.-]+/, '')
    .replace(/[|]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3 || cleaned.length > 80) return null;
  if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(cleaned)) return null;
  if (/^(?:monto|importe|operaci.n|fecha|hora|banco)$/i.test(searchable(cleaned))) return null;
  return cleaned;
}

function extractRecipient(text: string): LocalOcrField | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const labelPattern = /^(?:destinatario|pagaste\s+a|enviado\s+a|transferiste\s+a|recibido\s+por|para)\s*[:.-]?\s*(.*)$/i;

  for (let index = 0; index < lines.length; index += 1) {
    const comparable = lines[index].normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const match = comparable.match(labelPattern);
    if (!match) continue;

    const inlineOffset = match[1] ? comparable.lastIndexOf(match[1]) : -1;
    const originalValue = inlineOffset >= 0 ? lines[index].slice(inlineOffset) : lines[index + 1] ?? '';
    const recipient = cleanRecipient(originalValue);
    if (recipient) return { value: recipient, confidence: match[1] ? 88 : 82 };
  }
  return null;
}

function extractOccurredAt(text: string): LocalOcrField | null {
  const normalized = searchable(text);
  const match = normalized.match(
    /\b(0?[1-9]|[12]\d|3[01])\s+([a-z]{3,10})\.?\s+(20\d{2})\s+(0?\d|1[0-2]):([0-5]\d)\s*([ap])\.?\s*m\.?\b/
  );
  if (!match) return null;

  const month = MONTHS[match[2]];
  if (!month) return null;
  const day = match[1].padStart(2, '0');
  let hour = Number(match[4]);
  if (match[6] === 'p' && hour !== 12) hour += 12;
  if (match[6] === 'a' && hour === 12) hour = 0;
  return {
    value: `${match[3]}-${month}-${day}T${String(hour).padStart(2, '0')}:${match[5]}:00-05:00`,
    confidence: 92,
  };
}

export function parseLocalOcrText(text: string): LocalOcrSuggestion {
  const paymentMethod = classifyMethod(text);
  const amountCandidate = extractAmount(text);
  const amount = amountCandidate
    ? { value: amountCandidate.amount, confidence: amountCandidate.confidence }
    : null;
  const currency = amountCandidate
    ? { value: amountCandidate.currency, confidence: amountCandidate.confidence }
    : null;
  const operationCode = extractOperationCode(text);
  const recipient = extractRecipient(text);
  const occurredAt = extractOccurredAt(text);
  const fields = [paymentMethod, amount, currency, operationCode, recipient, occurredAt];
  const detected = fields.filter((field): field is LocalOcrField => field !== null);
  const overallConfidence = detected.length
    ? Math.round(detected.reduce((sum, field) => sum + field.confidence, 0) / detected.length)
    : 0;

  return {
    payment_method: paymentMethod,
    amount,
    currency,
    operation_code: operationCode,
    recipient,
    occurred_at: occurredAt,
    overallConfidence,
    hasCriticalGaps: fields.some((field) => field === null || field.confidence < 75),
  };
}

export function localSuggestionValues(
  suggestion: LocalOcrSuggestion
): Readonly<Record<LocalOcrFieldKey, string | null>> {
  return {
    payment_method: suggestion.payment_method?.value ?? null,
    amount: suggestion.amount?.value ?? null,
    currency: suggestion.currency?.value ?? null,
    operation_code: suggestion.operation_code?.value ?? null,
    recipient: suggestion.recipient?.value ?? null,
    occurred_at: suggestion.occurred_at?.value ?? null,
  };
}
