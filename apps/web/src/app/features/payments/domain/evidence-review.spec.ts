import { describe, it, expect } from 'vitest';
import {
  FormFieldState,
  ReviewableFieldKey,
  buildPartialCorrections,
  containsProhibitedFinancialCopy,
  getFieldSourceLabel,
  isIntegrityFailure,
  isReviewEligible,
  validateExactAmount,
  validateReviewReason,
} from './evidence-review';

describe('Evidence Review Domain & Invariants', () => {
  describe('isReviewEligible & isIntegrityFailure', () => {
    it('should allow review for EXTRACTED and REVIEWED evidence', () => {
      expect(isReviewEligible('EXTRACTED')).toBe(true);
      expect(isReviewEligible('REVIEWED')).toBe(true);
    });

    it('should allow review for eligible OCR failure codes', () => {
      expect(isReviewEligible('FAILED', 'OCR_NO_TEXT')).toBe(true);
      expect(isReviewEligible('FAILED', 'OCR_TIMEOUT')).toBe(true);
      expect(isReviewEligible('FAILED', 'OCR_ENGINE_ERROR')).toBe(true);
      expect(isReviewEligible('FAILED', 'OCR_ENGINE_UNAVAILABLE')).toBe(true);
    });

    it('should forbid review for integrity failures', () => {
      expect(isReviewEligible('FAILED', 'STORAGE_HASH_MISMATCH')).toBe(false);
      expect(isReviewEligible('FAILED', 'INVALID_FINAL_STORAGE_KEY')).toBe(false);
      expect(isReviewEligible('FAILED', 'STORAGE_OBJECT_NOT_FOUND')).toBe(false);

      expect(isIntegrityFailure('STORAGE_HASH_MISMATCH')).toBe(true);
      expect(isIntegrityFailure('INVALID_FINAL_STORAGE_KEY')).toBe(true);
      expect(isIntegrityFailure('STORAGE_OBJECT_NOT_FOUND')).toBe(true);
      expect(isIntegrityFailure('OCR_NO_TEXT')).toBe(false);
    });

    it('should forbid review for UPLOADED and PROCESSING states', () => {
      expect(isReviewEligible('UPLOADED')).toBe(false);
      expect(isReviewEligible('PROCESSING')).toBe(false);
    });
  });

  describe('getFieldSourceLabel', () => {
    it('should format labels correctly without inventing confidence', () => {
      expect(getFieldSourceLabel('OCR')).toBe('OCR');
      expect(getFieldSourceLabel('HUMAN_REVIEW')).toBe('Revisado');
    });
  });

  describe('buildPartialCorrections', () => {
    const defaultFormState = (): Record<ReviewableFieldKey, FormFieldState> => ({
      payment_method: { initialValue: 'YAPE', currentValue: 'YAPE', isExplicitlyCleared: false },
      amount: { initialValue: '80.00', currentValue: '80.00', isExplicitlyCleared: false },
      currency: { initialValue: 'PEN', currentValue: 'PEN', isExplicitlyCleared: false },
      operation_code: { initialValue: '123456', currentValue: '123456', isExplicitlyCleared: false },
      recipient: { initialValue: 'TIENDA A', currentValue: 'TIENDA A', isExplicitlyCleared: false },
      occurred_at: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
    });

    it('should omit unchanged fields completely from corrections', () => {
      const state = defaultFormState();
      state.amount = { initialValue: '80.00', currentValue: '30.00', isExplicitlyCleared: false };

      const corrections = buildPartialCorrections(state);

      expect(corrections).toEqual({
        amount: '30.00',
      });
      expect(Object.keys(corrections)).not.toContain('payment_method');
      expect(Object.keys(corrections)).not.toContain('recipient');
      expect(Object.keys(corrections)).not.toContain('currency');
      expect(Object.keys(corrections)).not.toContain('operation_code');
      expect(Object.keys(corrections)).not.toContain('occurred_at');
    });

    it('should include explicit null when field is explicitly cleared', () => {
      const state = defaultFormState();
      state.recipient = { initialValue: 'TIENDA A', currentValue: null, isExplicitlyCleared: true };

      const corrections = buildPartialCorrections(state);

      expect(corrections).toEqual({
        recipient: null,
      });
      expect(Object.prototype.hasOwnProperty.call(corrections, 'recipient')).toBe(true);
      expect(corrections.recipient).toBeNull();
      expect(Object.keys(corrections)).not.toContain('amount');
    });

    it('should include explicit null when user clears an existing text value', () => {
      const state = defaultFormState();
      state.operation_code = { initialValue: '123456', currentValue: '', isExplicitlyCleared: false };

      const corrections = buildPartialCorrections(state);

      expect(corrections).toEqual({
        operation_code: null,
      });
    });

    it('should return empty object if nothing changed', () => {
      const state = defaultFormState();
      const corrections = buildPartialCorrections(state);
      expect(corrections).toEqual({});
    });

    it('should omit currency when effective currency was null and was not modified', () => {
      const state = defaultFormState();
      state.currency = { initialValue: null, currentValue: null, isExplicitlyCleared: false };
      state.amount = { initialValue: '80.00', currentValue: '85.00', isExplicitlyCleared: false };

      const corrections = buildPartialCorrections(state);
      expect(corrections).toEqual({ amount: '85.00' });
      expect(Object.keys(corrections)).not.toContain('currency');
    });

    it('should include currency="PEN" when user modifies null currency to PEN', () => {
      const state = defaultFormState();
      state.currency = { initialValue: null, currentValue: 'PEN', isExplicitlyCleared: false };

      const corrections = buildPartialCorrections(state);
      expect(corrections).toEqual({ currency: 'PEN' });
    });

    it('should include currency=null when user explicitly clears PEN currency', () => {
      const state = defaultFormState();
      state.currency = { initialValue: 'PEN', currentValue: null, isExplicitlyCleared: true };

      const corrections = buildPartialCorrections(state);
      expect(corrections).toEqual({ currency: null });
      expect(corrections.currency).toBeNull();
    });

    it('should include currency=null when user selects null for an initial PEN currency', () => {
      const state = defaultFormState();
      state.currency = { initialValue: 'PEN', currentValue: null, isExplicitlyCleared: false };

      const corrections = buildPartialCorrections(state);
      expect(corrections).toEqual({ currency: null });
    });
  });

  describe('validateExactAmount', () => {
    it('should validate exact decimal strings matching ^[0-9]+\\.[0-9]{2}$', () => {
      expect(validateExactAmount('50.00')).toBe(true);
      expect(validateExactAmount('0.50')).toBe(true);
      expect(validateExactAmount('1250.75')).toBe(true);

      expect(validateExactAmount('50')).toBe(false);
      expect(validateExactAmount('50.0')).toBe(false);
      expect(validateExactAmount('50.000')).toBe(false);
      expect(validateExactAmount('abc')).toBe(false);
      expect(validateExactAmount('-10.00')).toBe(false);
      expect(validateExactAmount('')).toBe(false);
      expect(validateExactAmount(null)).toBe(false);
      expect(validateExactAmount(undefined)).toBe(false);
    });
  });

  describe('validateReviewReason', () => {
    it('should accept valid clean reason text', () => {
      const res = validateReviewReason('Monto verificado contra voucher físico.');
      expect(res.valid).toBe(true);
    });

    it('should reject empty or whitespace reason', () => {
      expect(validateReviewReason('').valid).toBe(false);
      expect(validateReviewReason('   ').valid).toBe(false);
    });

    it('should reject reason with HTML characters', () => {
      expect(validateReviewReason('Cambio <script>').valid).toBe(false);
      expect(validateReviewReason('Monto > 50').valid).toBe(false);
    });

    it('should reject reason exceeding 500 characters', () => {
      const longReason = 'a'.repeat(501);
      expect(validateReviewReason(longReason).valid).toBe(false);
    });

    it('should reject reason with control characters', () => {
      expect(validateReviewReason('Monto\x00corregido').valid).toBe(false);
      expect(validateReviewReason('Monto\x07corregido').valid).toBe(false);
    });
  });

  describe('Prohibited financial copy scanner', () => {
    it('should detect prohibited financial verification terms', () => {
      expect(containsProhibitedFinancialCopy('Pago confirmado')).toBe(true);
      expect(containsProhibitedFinancialCopy('Yape confirmado')).toBe(true);
      expect(containsProhibitedFinancialCopy('Plin confirmado')).toBe(true);
      expect(containsProhibitedFinancialCopy('Fondos recibidos')).toBe(true);
      expect(containsProhibitedFinancialCopy('Banco verificó')).toBe(true);
      expect(containsProhibitedFinancialCopy('Pago verificado')).toBe(true);
    });

    it('should allow legitimate digital payment and evidence analysis terms', () => {
      expect(containsProhibitedFinancialCopy('Pago digital registrado')).toBe(false);
      expect(containsProhibitedFinancialCopy('Comprobante analizado')).toBe(false);
      expect(containsProhibitedFinancialCopy('Datos detectados')).toBe(false);
      expect(containsProhibitedFinancialCopy('Comprobante revisado')).toBe(false);
      expect(containsProhibitedFinancialCopy('Datos revisados manualmente')).toBe(false);
      expect(containsProhibitedFinancialCopy('Revisión guardada')).toBe(false);
    });
  });
});
