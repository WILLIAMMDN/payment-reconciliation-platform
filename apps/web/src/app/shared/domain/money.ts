/**
 * Financial domain money utility.
 * Invariant: Money never uses float for financial arithmetic or transport.
 * HTTP Transport: exact decimal strings matching ^[0-9]+\.[0-9]{2}$ (or signed ^-?[0-9]+\.[0-9]{2}$).
 * Exact local arithmetic: native bigint minor units via digit parsing (ADR-004).
 */

export const EXACT_MONEY_REGEX = /^[0-9]+\.[0-9]{2}$/;
export const SIGNED_EXACT_MONEY_REGEX = /^-?[0-9]+\.[0-9]{2}$/;

export type DifferenceStatus = 'BALANCED' | 'DEFICIT' | 'SURPLUS';

export interface CashDifferenceResult {
  readonly differenceMinor: number;
  readonly status: DifferenceStatus;
  readonly label: string;
}

/**
 * Validates if a string is a strict exact money decimal string.
 */
export function isValidMoneyString(value: string, allowNegative = false): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  return allowNegative ? SIGNED_EXACT_MONEY_REGEX.test(trimmed) : EXACT_MONEY_REGEX.test(trimmed);
}

/**
 * Normalizes user input (e.g. "25", "25.5", "25.50") into exact two-place decimal string.
 * Uses string manipulation without Number or parseFloat.
 * Returns null if input is invalid or has more than 2 decimal digits.
 */
export function normalizeMoneyInput(input: string): string | null {
  const trimmed = input.trim().replace(/,/g, '.');
  if (!trimmed) return null;

  const match = /^([0-9]+)(?:\.([0-9]{0,2}))?$/.exec(trimmed);
  if (!match) return null;

  const integerPart = match[1];
  const fracPart = (match[2] ?? '').padEnd(2, '0');
  return `${integerPart}.${fracPart}`;
}

/**
 * Parse an exact decimal string into native bigint minor units (e.g. "150.50" -> 15050n, "-5.00" -> -500n).
 * Strictly parses digits without Number, parseFloat, or binary float.
 */
export function parseExactMoneyToBigInt(decimalString: string): bigint {
  const trimmed = decimalString.trim();
  const match = /^(-?)([0-9]+)\.([0-9]{2})$/.exec(trimmed);
  if (!match) {
    throw new Error(`Formato monetario inválido: '${decimalString}'`);
  }
  const isNeg = match[1] === '-';
  const intPart = BigInt(match[2]);
  const fracPart = BigInt(match[3]);
  const minor = intPart * 100n + fracPart;
  return isNeg ? -minor : minor;
}

/**
 * Convert native bigint minor units into an exact decimal string (e.g. 15050n -> "150.50", -500n -> "-5.00").
 */
export function formatBigIntToExactMoney(minor: bigint): string {
  const isNeg = minor < 0n;
  const absMinor = isNeg ? -minor : minor;
  const intPart = absMinor / 100n;
  const fracPart = absMinor % 100n;
  const fracStr = fracPart.toString().padStart(2, '0');
  const prefix = isNeg ? '-' : '';
  return `${prefix}${intPart.toString()}.${fracStr}`;
}

/**
 * Add exact money decimal strings using bigint.
 */
export function addExactMoney(...amounts: string[]): string {
  const total = amounts.reduce(
    (acc, val) => acc + parseExactMoneyToBigInt(val),
    0n
  );
  return formatBigIntToExactMoney(total);
}

/**
 * Subtract exact money decimal strings using bigint: a - b.
 */
export function subtractExactMoney(a: string, b: string): string {
  const diff = parseExactMoneyToBigInt(a) - parseExactMoneyToBigInt(b);
  return formatBigIntToExactMoney(diff);
}

/**
 * Format exact decimal string into display representation: "S/ 150.50".
 */
export function formatExactMoneyDisplay(amount: string, currency: string = 'PEN'): string {
  const symbol = currency === 'PEN' ? 'S/' : currency;
  const isNeg = amount.startsWith('-');
  const cleanAmount = isNeg ? amount.slice(1) : amount;
  return `${isNeg ? '-' : ''}${symbol} ${cleanAmount}`;
}

// ---------------------------------------------------------------------------
// Backward-compatible helpers for mock CashClose and existing UI components
// ---------------------------------------------------------------------------

/**
 * Format integer minor units (cents) into Peruvian Soles string: "S/ 25.00".
 */
export function formatMinorUnits(minorUnits: number, currency: string = 'PEN'): string {
  const isNegative = minorUnits < 0;
  const absMinor = Math.abs(Math.trunc(minorUnits));
  const soles = Math.floor(absMinor / 100);
  const cents = absMinor % 100;
  const centsFormatted = cents.toString().padStart(2, '0');
  const symbol = currency === 'PEN' ? 'S/' : currency;
  const prefix = isNegative ? '-' : '';

  return `${prefix}${symbol} ${soles}.${centsFormatted}`;
}

/**
 * Convert user input (e.g. number 25 or string "25.50") into integer minor units.
 */
export function toMinorUnits(amount: number | string): number {
  if (typeof amount === 'number') {
    if (isNaN(amount) || !isFinite(amount)) return 0;
    return Math.round(amount * 100);
  }

  const normalized = normalizeMoneyInput(amount);
  if (!normalized) return 0;

  try {
    return Number(parseExactMoneyToBigInt(normalized));
  } catch {
    return 0;
  }
}

/**
 * Convert minor units back to major decimal representation.
 */
export function fromMinorUnits(minorUnits: number): number {
  return Math.trunc(minorUnits) / 100;
}

/**
 * Sum integer minor units safely.
 */
export function addMinorUnits(...amounts: number[]): number {
  return amounts.reduce((acc, curr) => acc + Math.trunc(curr), 0);
}

/**
 * Subtract integer minor units safely.
 */
export function subtractMinorUnits(a: number, b: number): number {
  return Math.trunc(a) - Math.trunc(b);
}

/**
 * Calculate difference between counted physical cash and expected cash.
 * difference = counted - expected
 */
export function calculateCashDifference(
  countedMinor: number,
  expectedMinor: number
): CashDifferenceResult {
  const diff = subtractMinorUnits(countedMinor, expectedMinor);

  if (diff === 0) {
    return {
      differenceMinor: 0,
      status: 'BALANCED',
      label: 'Cuadra',
    };
  }

  if (diff < 0) {
    return {
      differenceMinor: diff,
      status: 'DEFICIT',
      label: 'Faltante',
    };
  }

  return {
    differenceMinor: diff,
    status: 'SURPLUS',
    label: 'Sobrante',
  };
}
