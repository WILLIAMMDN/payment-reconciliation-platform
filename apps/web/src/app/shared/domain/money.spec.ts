import { describe, it, expect } from 'vitest';
import {
  formatMinorUnits,
  toMinorUnits,
  fromMinorUnits,
  addMinorUnits,
  subtractMinorUnits,
  calculateCashDifference,
} from './money';

describe('Money Domain Utilities', () => {
  describe('formatMinorUnits', () => {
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
  });

  describe('toMinorUnits & fromMinorUnits', () => {
    it('should convert numbers to minor units correctly without float drift', () => {
      expect(toMinorUnits(25)).toBe(2500);
      expect(toMinorUnits(25.5)).toBe(2550);
      expect(toMinorUnits(0.1 + 0.2)).toBe(30); // 30 cents, handles float drift
    });

    it('should convert strings with decimal points or commas', () => {
      expect(toMinorUnits('25.00')).toBe(2500);
      expect(toMinorUnits('25,50')).toBe(2550);
      expect(toMinorUnits('  100  ')).toBe(10000);
      expect(toMinorUnits('invalid')).toBe(0);
    });

    it('should convert minor units to major units', () => {
      expect(fromMinorUnits(2500)).toBe(25);
      expect(fromMinorUnits(2550)).toBe(25.5);
    });
  });

  describe('arithmetic', () => {
    it('should add multiple minor units safely', () => {
      expect(addMinorUnits(2500, 1500, 500)).toBe(4500);
    });

    it('should subtract minor units safely', () => {
      expect(subtractMinorUnits(5000, 1200)).toBe(3800);
    });
  });

  describe('calculateCashDifference', () => {
    it('should return BALANCED when counted equals expected', () => {
      const result = calculateCashDifference(25000, 25000);
      expect(result.status).toBe('BALANCED');
      expect(result.differenceMinor).toBe(0);
      expect(result.label).toBe('Cuadra');
    });

    it('should return DEFICIT (Faltante) when counted is less than expected', () => {
      const result = calculateCashDifference(24000, 25000);
      expect(result.status).toBe('DEFICIT');
      expect(result.differenceMinor).toBe(-1000);
      expect(result.label).toBe('Faltante');
    });

    it('should return SURPLUS (Sobrante) when counted is more than expected', () => {
      const result = calculateCashDifference(26500, 25000);
      expect(result.status).toBe('SURPLUS');
      expect(result.differenceMinor).toBe(1500);
      expect(result.label).toBe('Sobrante');
    });
  });
});
