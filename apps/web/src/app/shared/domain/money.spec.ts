import { describe, it, expect } from 'vitest';
import {
  formatMinorUnits,
  toMinorUnits,
  calculateCashDifference,
  isValidMoneyString,
  normalizeMoneyInput,
  parseExactMoneyToBigInt,
  formatBigIntToExactMoney,
  addExactMoney,
  subtractExactMoney,
  formatExactMoneyDisplay,
} from './money';

describe('Money Domain Utilities (ADR-004)', () => {
  describe('isValidMoneyString', () => {
    it('should validate exact 2-decimal unsigned string', () => {
      expect(isValidMoneyString('150.50')).toBe(true);
      expect(isValidMoneyString('0.00')).toBe(true);
      expect(isValidMoneyString('10.99')).toBe(true);
      expect(isValidMoneyString('10')).toBe(false);
      expect(isValidMoneyString('10.5')).toBe(false);
      expect(isValidMoneyString('10.500')).toBe(false);
      expect(isValidMoneyString('S/ 10.50')).toBe(false);
      expect(isValidMoneyString('-10.50')).toBe(false);
    });

    it('should validate signed string only when allowed', () => {
      expect(isValidMoneyString('-10.50', true)).toBe(true);
      expect(isValidMoneyString('10.50', true)).toBe(true);
      expect(isValidMoneyString('-0.00', true)).toBe(true);
      expect(isValidMoneyString('+10.50', true)).toBe(false);
    });
  });

  describe('normalizeMoneyInput', () => {
    it('should normalize valid inputs to exact two-decimal string', () => {
      expect(normalizeMoneyInput('25')).toBe('25.00');
      expect(normalizeMoneyInput('25.5')).toBe('25.50');
      expect(normalizeMoneyInput('25.50')).toBe('25.50');
      expect(normalizeMoneyInput(' 100,5 ')).toBe('100.50');
      expect(normalizeMoneyInput('0')).toBe('0.00');
      expect(normalizeMoneyInput('0.05')).toBe('0.05');
    });

    it('should reject invalid or excessive precision inputs', () => {
      expect(normalizeMoneyInput('25.555')).toBe(null);
      expect(normalizeMoneyInput('abc')).toBe(null);
      expect(normalizeMoneyInput('')).toBe(null);
    });
  });

  describe('parseExactMoneyToBigInt and formatBigIntToExactMoney', () => {
    it('should parse exact decimal strings into native bigint minor units without float', () => {
      expect(parseExactMoneyToBigInt('150.50')).toBe(15050n);
      expect(parseExactMoneyToBigInt('0.00')).toBe(0n);
      expect(parseExactMoneyToBigInt('0.05')).toBe(5n);
      expect(parseExactMoneyToBigInt('-5.00')).toBe(-500n);
    });

    it('should throw on invalid format', () => {
      expect(() => parseExactMoneyToBigInt('150.5')).toThrow();
      expect(() => parseExactMoneyToBigInt('150')).toThrow();
    });

    it('should format bigint minor units into exact decimal strings', () => {
      expect(formatBigIntToExactMoney(15050n)).toBe('150.50');
      expect(formatBigIntToExactMoney(0n)).toBe('0.00');
      expect(formatBigIntToExactMoney(5n)).toBe('0.05');
      expect(formatBigIntToExactMoney(-500n)).toBe('-5.00');
    });
  });

  describe('addExactMoney and subtractExactMoney', () => {
    it('should add exact strings without binary float drift', () => {
      // In binary float: 0.1 + 0.2 = 0.30000000000000004
      expect(addExactMoney('0.10', '0.20')).toBe('0.30');
      expect(addExactMoney('100.50', '25.25', '14.25')).toBe('140.00');
    });

    it('should subtract exact strings safely', () => {
      expect(subtractExactMoney('150.00', '25.50')).toBe('124.50');
      expect(subtractExactMoney('20.00', '25.00')).toBe('-5.00');
    });
  });

  describe('formatExactMoneyDisplay', () => {
    it('should format display string with currency', () => {
      expect(formatExactMoneyDisplay('150.50')).toBe('S/ 150.50');
      expect(formatExactMoneyDisplay('-5.00')).toBe('-S/ 5.00');
      expect(formatExactMoneyDisplay('100.00', 'USD')).toBe('USD 100.00');
    });
  });

  describe('backward compatibility: formatMinorUnits, toMinorUnits, calculateCashDifference', () => {
    it('should format positive minor units to standard PEN string', () => {
      expect(formatMinorUnits(2500)).toBe('S/ 25.00');
      expect(formatMinorUnits(15050)).toBe('S/ 150.50');
      expect(formatMinorUnits(5)).toBe('S/ 0.05');
      expect(formatMinorUnits(0)).toBe('S/ 0.00');
    });

    it('should format negative minor units properly', () => {
      expect(formatMinorUnits(-1000)).toBe('-S/ 10.00');
      expect(formatMinorUnits(-2550)).toBe('-S/ 25.50');
    });

    it('should convert strings and numbers to minor units', () => {
      expect(toMinorUnits(25)).toBe(2500);
      expect(toMinorUnits(25.5)).toBe(2550);
      expect(toMinorUnits('25.00')).toBe(2500);
      expect(toMinorUnits('25,50')).toBe(2550);
      expect(toMinorUnits('  100  ')).toBe(10000);
      expect(toMinorUnits('invalid')).toBe(0);
    });

    it('should calculate cash difference', () => {
      const balanced = calculateCashDifference(25000, 25000);
      expect(balanced.status).toBe('BALANCED');
      expect(balanced.differenceMinor).toBe(0);

      const deficit = calculateCashDifference(24000, 25000);
      expect(deficit.status).toBe('DEFICIT');
      expect(deficit.differenceMinor).toBe(-1000);

      const surplus = calculateCashDifference(26500, 25000);
      expect(surplus.status).toBe('SURPLUS');
      expect(surplus.differenceMinor).toBe(1500);
    });
  });
});
