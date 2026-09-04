/**
 * Financial domain money utility.
 * Invariant: Money never uses float for calculations.
 * All amounts internally represented in minor units (integer centavos).
 * e.g., 2500 = S/ 25.00
 */

export type DifferenceStatus = 'BALANCED' | 'DEFICIT' | 'SURPLUS';

export interface CashDifferenceResult {
  readonly differenceMinor: number;
  readonly status: DifferenceStatus;
  readonly label: string;
}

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
 * Convert user input (e.g. number 25 or string "25.50") into integer minor units (e.g. 2550).
 * Rejects invalid non-numeric inputs.
 */
export function toMinorUnits(amount: number | string): number {
  if (typeof amount === 'number') {
    if (isNaN(amount) || !isFinite(amount)) return 0;
    return Math.round(amount * 100);
  }

  const sanitized = amount.trim().replace(/,/g, '.');
  if (!sanitized) return 0;

  const parsed = parseFloat(sanitized);
  if (isNaN(parsed) || !isFinite(parsed)) return 0;

  return Math.round(parsed * 100);
}

/**
 * Convert minor units back to major decimal representation (strictly for input display if needed).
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
