/**
 * Generic receipt extractor for Qadra.
 *
 * Operates on OCR normalized output (`parsedText`, `words`, coordinates).
 * Identifies candidates for:
 * - amount
 * - currency
 * - operation_code / reference
 * - occurred_at
 * - counterparty
 * - payment_method / institution
 *
 * Rules:
 * - DOES NOT depend exclusively on Yape/Plin.
 * - Works on any receipt (banks, payment slips, POS tickets, unknown vouchers).
 * - NEVER invents values. If missing or ambiguous, keeps as undefined.
 */

export interface ReceiptOcrWord {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ReceiptOcrPayload {
  readonly parsedText: string;
  readonly words?: readonly ReceiptOcrWord[];
  readonly orientation?: number;
}

export interface ExtractedCandidate<T> {
  readonly value: T;
  readonly confidence: number; // 0 to 100
  readonly rawText?: string;
}

export interface ExtractedReceiptResult {
  readonly amount?: ExtractedCandidate<string>;
  readonly currency?: ExtractedCandidate<string>;
  readonly operation_code?: ExtractedCandidate<string>;
  readonly occurred_at?: ExtractedCandidate<string>;
  readonly counterparty?: ExtractedCandidate<string>;
  readonly payment_method?: ExtractedCandidate<string>;
  readonly overallConfidence: number;
  readonly hasGaps: boolean;
}

const MONTH_MAP: Record<string, string> = {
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
  set: '09',
  sep: '09',
  setiembre: '09',
  septiembre: '09',
  oct: '10',
  octubre: '10',
  nov: '11',
  noviembre: '11',
  dic: '12',
  diciembre: '12',
};

const EXPLICIT_CURRENCY_AMOUNT_REGEX =
  /(?:S\s*[\/|]\s*\.?|USD\b|PEN\b|\$)\s*([0-9]{1,6}(?:[.,][0-9]{2})?)\b(?![.,])/i;

const WALLET_AMOUNT_CONTEXT_REGEX = /\b(?:yape|yapeaste|plin|plinteaste)\b/i;
const WALLET_AMOUNT_ACTION_REGEX = /\b(?:yapeaste|plinteaste|enviaste|pagaste|recibiste)\b/i;
const WALLET_AMOUNT_LINE_REGEX =
  /^(?:(?:S|5)\s*[\/|]?\s*\.?\s*)?([0-9]{1,6}(?:[.,][0-9]{2})?)$/i;
const SECURITY_METADATA_REGEX = /\b(?:seguridad|clave|token)\b/i;

const ADJACENT_COUNTERPARTY_WINDOW = 3;

export function extractGenericReceipt(payload: ReceiptOcrPayload): ExtractedReceiptResult {
  const text = payload.parsedText || '';
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const methodCandidate = extractPaymentMethod(text);
  const amountCandidate = extractAmount(text, lines, methodCandidate?.value);
  const currencyCandidate = extractCurrency(text, amountCandidate);
  const opCandidate = extractOperationCode(text, lines, payload.words);
  const dateCandidate = extractOccurredAt(text);
  const counterpartyCandidate = extractCounterparty(text, lines);

  // Calculate overall confidence and gaps
  const hasGaps = !amountCandidate || !opCandidate;

  const weights = [
    { candidate: amountCandidate, weight: 0.35 },
    { candidate: opCandidate, weight: 0.30 },
    { candidate: dateCandidate, weight: 0.15 },
    { candidate: counterpartyCandidate, weight: 0.10 },
    { candidate: methodCandidate, weight: 0.10 },
  ];

  let weightedSum = 0;
  let totalWeight = 0;
  for (const item of weights) {
    if (item.candidate) {
      weightedSum += item.candidate.confidence * item.weight;
      totalWeight += item.weight;
    }
  }

  const overallConfidence = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;

  return {
    amount: amountCandidate,
    currency: currencyCandidate,
    operation_code: opCandidate,
    occurred_at: dateCandidate,
    counterparty: counterpartyCandidate,
    payment_method: methodCandidate,
    overallConfidence,
    hasGaps,
  };
}

/**
 * Extracts money amount from text.
 */
function extractAmount(
  text: string,
  lines: readonly string[],
  paymentMethod?: string
): ExtractedCandidate<string> | undefined {
  // 1. Explicit currency prefix pattern: S/ 25, S/.45, $45, USD 100.00, PEN 45
  const matchPrefix = EXPLICIT_CURRENCY_AMOUNT_REGEX.exec(text);
  if (matchPrefix?.[1]) {
    const norm = normalizeAmount(matchPrefix[1]);
    if (norm) {
      return { value: norm, confidence: 95, rawText: matchPrefix[0] };
    }
  }

  // 2. Strong action or label words may carry whole or two-decimal amounts.
  const labelRegex =
    /(?:\b(?:monto|total|importe|pago|enviaste|yapeaste|plinteaste|pagaste|recibiste)\b[^\d\n]{0,15})([0-9]{1,6}(?:[.,][0-9]{2})?)\b(?![.,])/i;
  const matchLabel = labelRegex.exec(text);
  if (matchLabel?.[1]) {
    const norm = normalizeAmount(matchLabel[1]);
    if (norm) {
      return { value: norm, confidence: 90, rawText: matchLabel[0] };
    }
  }

  // 3. Line with standalone amount (e.g. "25.00" on its own line)
  for (const line of lines) {
    const standaloneMatch = /^[\s~*_]*([0-9]{1,6}[.,][0-9]{2})[\s~*_]*$/.exec(line);
    if (standaloneMatch?.[1]) {
      const norm = normalizeAmount(standaloneMatch[1]);
      if (norm) {
        return { value: norm, confidence: 75, rawText: line };
      }
    }
  }

  // 4. Wallet fallback for real-world OCR that drops/deforms the `S/` prefix.
  // Only accept a compact amount immediately after a Yape/Plin cue; this keeps
  // arbitrary integers such as operation codes, phones and security codes out.
  if (
    (paymentMethod === 'YAPE' || paymentMethod === 'PLIN') &&
    WALLET_AMOUNT_CONTEXT_REGEX.test(text)
  ) {
    const actionLineIndex = lines.findIndex((line) => WALLET_AMOUNT_ACTION_REGEX.test(line));
    const walletLineIndex =
      actionLineIndex >= 0
        ? actionLineIndex
        : lines.findIndex((line) => WALLET_AMOUNT_CONTEXT_REGEX.test(line));
    if (walletLineIndex >= 0) {
      const windowEnd = Math.min(lines.length, walletLineIndex + 4);
      for (let i = walletLineIndex + 1; i < windowEnd; i++) {
        const previousLine = lines[i - 1] ?? '';
        if (SECURITY_METADATA_REGEX.test(previousLine) || SECURITY_METADATA_REGEX.test(lines[i])) {
          continue;
        }

        const walletMatch = WALLET_AMOUNT_LINE_REGEX.exec(lines[i]);
        if (!walletMatch?.[1]) {
          continue;
        }

        const norm = normalizeAmount(walletMatch[1]);
        if (norm) {
          return { value: norm, confidence: 82, rawText: lines[i] };
        }
      }
    }
  }

  // 5. Fallback: any 2-decimal number in text not looking like a date or time
  const anyDecimalRegex = /\b([0-9]{1,6}[.,][0-9]{2})\b/g;
  let match: RegExpExecArray | null;
  while ((match = anyDecimalRegex.exec(text)) !== null) {
    const val = match[1];
    // Filter out common non-amounts (e.g., 20.26 or time-like)
    const norm = normalizeAmount(val);
    if (norm && !isLikelyYearOrTime(norm, text, match.index)) {
      return { value: norm, confidence: 65, rawText: val };
    }
  }

  return undefined;
}

function normalizeAmount(raw: string): string | undefined {
  const clean = raw.replace(',', '.').trim();
  const num = Number(clean);
  if (Number.isFinite(num) && num > 0 && num < 1_000_000) {
    return num.toFixed(2);
  }
  return undefined;
}

function isLikelyYearOrTime(amount: string, text: string, index: number): boolean {
  // If followed by / or - or preceded by /, it's part of a date
  const before = text.slice(Math.max(0, index - 2), index);
  const after = text.slice(index + amount.length, index + amount.length + 2);
  return before.includes('/') || before.includes(':') || after.includes('/') || after.includes(':');
}

/**
 * Extracts currency (PEN vs USD). Defaults to PEN in Peruvian receipt context.
 */
function extractCurrency(
  text: string,
  amountCandidate?: ExtractedCandidate<string>
): ExtractedCandidate<string> {
  if (/(?:\b(?:USD|d[oó]lares)\b|\$)/i.test(text)) {
    return { value: 'USD', confidence: 95 };
  }
  if (/(?:S\s*[\/|]\s*\.?|\b(?:PEN|soles)\b)/i.test(text)) {
    return { value: 'PEN', confidence: 95 };
  }
  // Default to PEN if amount exists
  return { value: 'PEN', confidence: amountCandidate ? 85 : 50 };
}

/**
 * Extracts operation code / reference number.
 */
function extractOperationCode(
  text: string,
  lines: readonly string[],
  words?: readonly ReceiptOcrWord[]
): ExtractedCandidate<string> | undefined {
  // 1. Explicit labeled operation code:
  // e.g. "Número de operación: 12345678", "Nro. op: 987654", "Operación 00452312"
  const opLabelRegex =
    /(?:n[uú]mero\s+(?:de\s+)?operaci[oó]n|nro\.?\s*op|n[uú]m\.?\s*op|operaci[oó]n|ref(?:erencia)?|constancia|c[oó]digo|transacci[oó]n)[:\s.#]*([A-Z0-9-]{4,20})\b/i;
  const matchLabel = opLabelRegex.exec(text);
  if (matchLabel?.[1]) {
    const code = cleanOpCode(matchLabel[1]);
    if (code) {
      return { value: code, confidence: 92, rawText: matchLabel[0] };
    }
  }

  // 2. Scan lines following an operation label:
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(?:operaci[oó]n|nro\.?\s*op|referencia|constancia)/i.test(line)) {
      // Check next line if current line didn't contain digits
      if (i + 1 < lines.length) {
        const nextLineMatch = /^[\s#]*([0-9]{4,16})[\s]*$/.exec(lines[i + 1]);
        if (nextLineMatch?.[1]) {
          return { value: nextLineMatch[1], confidence: 90, rawText: lines[i + 1] };
        }
      }
    }
  }

  // 3. Check spatial words if available:
  if (words && words.length > 0) {
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (/operaci[oó]n/i.test(w.text)) {
        // Look for next word on roughly the same horizontal line (top diff < 15px) or below
        for (let j = i + 1; j < Math.min(words.length, i + 5); j++) {
          const candidateWord = words[j];
          if (/^[0-9]{4,16}$/.test(candidateWord.text)) {
            return { value: candidateWord.text, confidence: 88, rawText: candidateWord.text };
          }
        }
      }
    }
  }

  // 4. Standalone sequence of 8-12 digits (typical voucher/Yape/Plin op code)
  // Not matching phone numbers (9XXXXXXXX in Peru) unless no other candidates
  const standaloneDigitsRegex = /\b([0-9]{6,14})\b/g;
  let digitMatch: RegExpExecArray | null;
  while ((digitMatch = standaloneDigitsRegex.exec(text)) !== null) {
    const candidate = digitMatch[1];
    // Exclude Peruvian cell phones (starts with 9, 9 digits long) unless explicit op code
    if (/^9\d{8}$/.test(candidate)) {
      continue;
    }
    // Exclude date sequences (e.g. 20260914)
    if (/^(?:19|20)\d{6}$/.test(candidate)) {
      continue;
    }
    return { value: candidate, confidence: 70, rawText: candidate };
  }

  return undefined;
}

function cleanOpCode(raw: string): string | undefined {
  const clean = raw.replace(/^[#:\s]+/, '').trim();
  if (clean.length >= 4 && clean.length <= 20) {
    return clean;
  }
  return undefined;
}

/**
 * Extracts occurred_at timestamp or date string.
 */
function extractOccurredAt(text: string): ExtractedCandidate<string> | undefined {
  // Pattern 1: Date + time: 14/09/2026 12:30 (:00)? (am|pm)?
  const fullDateTimeRegex =
    /\b([0-3]?[0-9][/-][0-1]?[0-9][/-](?:20)?[0-9]{2})\s+(?:a\s+las\s+)?([0-2]?[0-9]:[0-5][0-9](?::[0-5][0-9])?(?:\s*[ap]\.?m\.?)?)/i;
  const matchFull = fullDateTimeRegex.exec(text);
  if (matchFull) {
    const datePart = normalizeDateString(matchFull[1]);
    const timePart = matchFull[2].trim();
    if (datePart) {
      return { value: `${datePart} ${timePart}`, confidence: 92, rawText: matchFull[0] };
    }
  }

  // Pattern 2: Natural Spanish date: "14 set 2026 - 12:30 pm" or "14 de setiembre de 2026, 12:30"
  const naturalDateRegex =
    /([0-3]?[0-9])\s+(?:de\s+)?(ene|enero|feb|febrero|mar|marzo|abr|abril|may|mayo|jun|junio|jul|julio|ago|agosto|set|sep|setiembre|septiembre|oct|octubre|nov|noviembre|dic|diciembre)[.\s]+(?:de\s+)?((?:20)?[0-9]{2})[^\d\n]*([0-2]?[0-9]:[0-5][0-9](?:\s*[ap]\.?m\.?)?)?/i;
  const matchNat = naturalDateRegex.exec(text);
  if (matchNat) {
    const day = matchNat[1].padStart(2, '0');
    const monthKey = matchNat[2].toLowerCase();
    const month = MONTH_MAP[monthKey] || '01';
    let year = matchNat[3];
    if (year.length === 2) year = `20${year}`;
    const timePart = matchNat[4]?.trim();
    const formatted = timePart ? `${year}-${month}-${day} ${timePart}` : `${year}-${month}-${day}`;
    return { value: formatted, confidence: 90, rawText: matchNat[0] };
  }

  // Pattern 3: Date only DD/MM/YYYY
  const dateOnlyRegex = /\b([0-3]?[0-9][/-][0-1]?[0-9][/-](?:20)?[0-9]{2})\b/;
  const matchDate = dateOnlyRegex.exec(text);
  if (matchDate) {
    const norm = normalizeDateString(matchDate[1]);
    if (norm) {
      return { value: norm, confidence: 75, rawText: matchDate[0] };
    }
  }

  return undefined;
}

function normalizeDateString(raw: string): string | undefined {
  const parts = raw.split(/[/-]/);
  if (parts.length === 3) {
    const day = parts[0].padStart(2, '0');
    const month = parts[1].padStart(2, '0');
    let year = parts[2];
    if (year.length === 2) year = `20${year}`;
    return `${year}-${month}-${day}`;
  }
  return undefined;
}

/**
 * Extracts counterparty / recipient name.
 */
function extractCounterparty(
  text: string,
  lines: readonly string[]
): ExtractedCandidate<string> | undefined {
  // Pattern 1: Labeled: "Para: Juan Perez", "Destino: Comercial S.A.", "Enviaste a Carlos"
  // Note: Match only single-line text without matching newline characters
  const labelRegex =
    /(?:para|destino|destinatario|beneficiario|titular|enviaste\s+a|pagaste\s+a)[:\s]+([A-Za-zÁÉÍÓÚáéíóúñÑ\t .]{3,40})/i;
  const match = labelRegex.exec(text);
  if (match?.[1]) {
    const name = cleanName(match[1]);
    if (name) {
      return { value: name, confidence: 88, rawText: match[0] };
    }
  }

  // Pattern 2: Scan line after "Para" or "Destino"
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(?:para|destino|destinatario|enviaste\s+a)$/i.test(line)) {
      if (i + 1 < lines.length) {
        const candidate = cleanName(lines[i + 1]);
        if (candidate) {
          return { value: candidate, confidence: 85, rawText: lines[i + 1] };
        }
      }
    }
  }

  // Pattern 3: A nearby unlabeled name after a strong explicit-currency amount.
  // Keep the window small and reject receipt metadata before accepting a line.
  for (let i = 0; i < lines.length; i++) {
    if (!EXPLICIT_CURRENCY_AMOUNT_REGEX.test(lines[i])) {
      continue;
    }

    const windowEnd = Math.min(lines.length, i + ADJACENT_COUNTERPARTY_WINDOW + 1);
    for (let candidateIndex = i + 1; candidateIndex < windowEnd; candidateIndex++) {
      const candidate = cleanName(lines[candidateIndex]);
      if (candidate && isPlausibleAdjacentCounterparty(candidate)) {
        return { value: candidate, confidence: 72, rawText: lines[candidateIndex] };
      }
    }
  }

  return undefined;
}

function isPlausibleAdjacentCounterparty(candidate: string): boolean {
  if (!/\p{L}/u.test(candidate) || /^[\d\s#.,:/-]+$/.test(candidate)) {
    return false;
  }

  if (
    /^(?:para|destino|destinatario|beneficiario|titular)\b/i.test(candidate) ||
    /\b(?:yape|plin|bcp|bbva|interbank|scotiabank|banco|transferencia|dep[o\u00f3]sito|efectivo|tarjeta|visa|mastercard)\b/i.test(
      candidate,
    ) ||
    /\b(?:operaci[o\u00f3]n|nro\.?\s*op|referencia|constancia|c[o\u00f3]digo|transacci[o\u00f3]n|seguridad|clave|token|cci)\b/i.test(
      candidate,
    ) ||
    /\b(?:monto|total|importe|pago|enviaste|yapeaste|plinteaste|pagaste|recibiste|comprobante|exitos[oa]|fecha|hora|gracias|detalle|concepto|mensaje|compartir|descargar|guardar|continuar|finalizado|aprobado)\b/i.test(
      candidate,
    ) ||
    /\b(?:tel[e\u00e9]fono|celular|whatsapp)\b/i.test(candidate) ||
    /(?:\+?51[\s-]*)?9\d{8}\b/.test(candidate) ||
    /\b(?:[0-3]?\d[/-][0-1]?\d[/-](?:19|20)?\d{2}|[0-2]?\d:[0-5]\d)\b/.test(candidate) ||
    /\b(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|set(?:iembre)?|sep(?:tiembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\b/i.test(
      candidate,
    ) ||
    /^(?=[A-Z0-9-]{4,20}$)(?=.*[A-Z])(?=.*\d)[A-Z0-9-]+$/.test(candidate)
  ) {
    return false;
  }

  const nameCharacters = candidate.match(/[\p{L}*]/gu)?.length ?? 0;
  const nameParts = candidate.split(/\s+/).filter((part) => /[\p{L}*]/u.test(part));
  return nameCharacters >= 3 && (candidate.includes('*') || nameParts.length >= 2);
}

function cleanName(raw: string): string | undefined {
  const firstLine = raw.split(/[\r\n]+/)[0] || '';
  const trimmed = firstLine
    .replace(/^(?:a|para|de)\s+/i, '')
    .trim();
  // Filter out system words
  if (/^(?:yape|plin|bcp|bbva|interbank|scotiabank|comprobante|monto|exitoso|pago|n[uú]mero|operaci[oó]n)/i.test(trimmed)) {
    return undefined;
  }
  if (trimmed.length >= 3 && trimmed.length <= 50) {
    return trimmed;
  }
  return undefined;
}

/**
 * Extracts payment method / banking institution when explicitly mentioned.
 */
function extractPaymentMethod(text: string): ExtractedCandidate<string> | undefined {
  const upper = text.toUpperCase();

  if (/\b(?:YAPE|YAPEASTE)\b/.test(upper)) {
    return { value: 'YAPE', confidence: 96 };
  }
  if (/\b(?:PLIN|PLINTEASTE)\b/.test(upper)) {
    return { value: 'PLIN', confidence: 96 };
  }
  if (/\b(?:BCP|BANCO DE CR[EÉ]DITO)\b/.test(upper)) {
    return { value: 'BANK_TRANSFER', confidence: 92, rawText: 'BCP' };
  }
  if (/\b(?:BBVA|CONTINENTAL)\b/.test(upper)) {
    return { value: 'BANK_TRANSFER', confidence: 92, rawText: 'BBVA' };
  }
  if (/\bINTERBANK\b/.test(upper)) {
    return { value: 'BANK_TRANSFER', confidence: 92, rawText: 'Interbank' };
  }
  if (/\bSCOTIABANK\b/.test(upper)) {
    return { value: 'BANK_TRANSFER', confidence: 92, rawText: 'Scotiabank' };
  }
  if (/\bBANCO DE LA NACI[OÓ]N\b/.test(upper)) {
    return { value: 'BANK_TRANSFER', confidence: 92, rawText: 'Banco de la Nación' };
  }
  if (/\b(?:TRANSFERENCIA|DEP[OÓ]SITO)\b/.test(upper)) {
    return { value: 'BANK_TRANSFER', confidence: 85 };
  }

  return undefined;
}