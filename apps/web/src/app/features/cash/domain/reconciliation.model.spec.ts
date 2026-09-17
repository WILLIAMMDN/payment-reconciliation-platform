import { describe, it, expect } from 'vitest';
import {
  ANOMALY_TITLE_MAP,
  formatReconciliationMoneyDisplay,
  parseAnomalyForDisplay,
} from './reconciliation.model';
import { ReconciliationAnomalyRead } from '../data-access/reconciliation-http.models';

describe('reconciliation.model', () => {
  describe('formatReconciliationMoneyDisplay', () => {
    it('formats exact four-decimal major string to two decimals without float conversion', () => {
      expect(formatReconciliationMoneyDisplay('100.0000')).toBe('S/ 100.00');
      expect(formatReconciliationMoneyDisplay('150.5000')).toBe('S/ 150.50');
      expect(formatReconciliationMoneyDisplay('0.0000')).toBe('S/ 0.00');
      expect(formatReconciliationMoneyDisplay('25.9999')).toBe('S/ 25.99');
    });

    it('formats negative amounts correctly', () => {
      expect(formatReconciliationMoneyDisplay('-10.0000')).toBe('-S/ 10.00');
      expect(formatReconciliationMoneyDisplay('-5.5000')).toBe('-S/ 5.50');
    });

    it('handles alternative currencies', () => {
      expect(formatReconciliationMoneyDisplay('85.0000', 'USD')).toBe('USD 85.00');
    });

    it('handles empty or null safely', () => {
      expect(formatReconciliationMoneyDisplay(null)).toBe('');
      expect(formatReconciliationMoneyDisplay(undefined)).toBe('');
      expect(formatReconciliationMoneyDisplay('')).toBe('');
    });
  });

  describe('ANOMALY_TITLE_MAP', () => {
    it('maps all 6 canonical anomaly types to non-accusatory Spanish copy', () => {
      expect(ANOMALY_TITLE_MAP.SALE_WITHOUT_PAYMENT).toBe('Venta sin pago completo');
      expect(ANOMALY_TITLE_MAP.PAYMENT_WITHOUT_SALE).toBe('Pago sin venta asociada');
      expect(ANOMALY_TITLE_MAP.POSSIBLE_DUPLICATE_PAYMENT).toBe('Posible pago duplicado');
      expect(ANOMALY_TITLE_MAP.CONFIRMED_DUPLICATE_PAYMENT).toBe('Pago marcado como duplicado');
      expect(ANOMALY_TITLE_MAP.PAYMENT_AMOUNT_MISMATCH).toBe('Diferencia en el monto');
      expect(ANOMALY_TITLE_MAP.DECLARED_METHOD_MISMATCH).toBe('El medio de pago no coincide');
    });
  });

  describe('parseAnomalyForDisplay', () => {
    it('formats SALE_WITHOUT_PAYMENT with expected and observed amounts', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-1',
        type: 'SALE_WITHOUT_PAYMENT',
        status: 'OPEN',
        sale_id: 'sale-123',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '80.0000',
        observed_amount: '50.0000',
        currency: 'PEN',
        details: { reason_code: 'NO_PAYMENT_ALLOCATION' },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('Venta sin pago completo');
      expect(parsed.expectedLabel).toBe('Esperado por venta');
      expect(parsed.expectedDisplay).toBe('S/ 80.00');
      expect(parsed.observedLabel).toBe('Pago registrado');
      expect(parsed.observedDisplay).toBe('S/ 50.00');
      expect(parsed.saleId).toBe('sale-123');
    });

    // Test K: PAYMENT_AMOUNT_MISMATCH with real backend shape (ALLOCATED_TOTAL_DIFFERS)
    it('formats PAYMENT_AMOUNT_MISMATCH with real backend shape ALLOCATED_TOTAL_DIFFERS (Test K)', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-mismatch-1',
        type: 'PAYMENT_AMOUNT_MISMATCH',
        status: 'OPEN',
        sale_id: 'sale-abc-123',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '100.0000',
        observed_amount: '80.0000',
        currency: 'PEN',
        details: {
          reason_code: 'ALLOCATED_TOTAL_DIFFERS',
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('Diferencia en el monto de la venta');
      expect(parsed.explanation).toBe('El total asignado a la venta no coincide con el total de la venta.');
      expect(parsed.expectedLabel).toBe('Total de la venta');
      expect(parsed.expectedDisplay).toBe('S/ 100.00');
      expect(parsed.observedLabel).toBe('Total asignado');
      expect(parsed.observedDisplay).toBe('S/ 80.00');
      expect(parsed.saleId).toBe('sale-abc-123');
      expect(parsed.paymentId).toBeNull();
      // Must NOT mention comprobante
      expect(parsed.expectedLabel).not.toContain('Comprobante');
      expect(parsed.explanation).not.toContain('comprobante');
    });

    it('formats PAYMENT_AMOUNT_MISMATCH with safe generic fallback when reason code is unknown', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-2',
        type: 'PAYMENT_AMOUNT_MISMATCH',
        status: 'OPEN',
        sale_id: 'sale-456',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '50.0000',
        observed_amount: '40.0000',
        currency: 'PEN',
        details: {
          reason_code: 'FUTURE_UNKNOWN_REASON',
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('Diferencia en el monto');
      expect(parsed.explanation).toBe('El monto registrado no coincide con el monto esperado.');
      expect(parsed.observedLabel).toBe('Monto registrado');
      expect(parsed.observedDisplay).toBe('S/ 40.00');
      expect(parsed.expectedLabel).toBe('Monto esperado');
      expect(parsed.expectedDisplay).toBe('S/ 50.00');
      expect(parsed.expectedLabel).not.toContain('Comprobante');
      expect(parsed.explanation).not.toContain('comprobante');
    });

    it('formats DECLARED_METHOD_MISMATCH with friendly method labels', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-3',
        type: 'DECLARED_METHOD_MISMATCH',
        status: 'OPEN',
        sale_id: null,
        payment_id: 'pay-777',
        related_payment_id: null,
        expected_amount: null,
        observed_amount: '35.0000',
        currency: 'PEN',
        details: {
          reason_code: 'DECLARED_YAPE_DETECTED_PLIN',
          evidence_id: 'ev-888',
          detected_method_source: 'OCR',
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('El medio de pago no coincide');
      expect(parsed.declaredMethod).toBe('Yape');
      expect(parsed.detectedMethod).toBe('Plin');
      expect(parsed.sourceLabel).toBe('Lectura automática (OCR)');
      expect(parsed.observedDisplay).toBe('S/ 35.00');
    });

    // Test L: all real backend duplicate signals translate correctly
    it('translates all real backend duplicate signals correctly (Test L)', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-dup-all',
        type: 'POSSIBLE_DUPLICATE_PAYMENT',
        status: 'OPEN',
        sale_id: null,
        payment_id: 'pay-1',
        related_payment_id: 'pay-2',
        expected_amount: null,
        observed_amount: '50.0000',
        currency: 'PEN',
        details: {
          reason_code: 'ACTIVE_DUPLICATE_CANDIDATE',
          candidate_id: 'cand-1',
          signals: [
            'IDENTICAL_EVIDENCE_SHA',
            'SAME_OPERATION_CODE',
            'SAME_AMOUNT',
            'SAME_METHOD',
            'SAME_CURRENCY',
            'NEAR_OCCURRED_AT',
            'SAME_RECIPIENT',
          ],
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('Posible pago duplicado');
      expect(parsed.signals).toEqual([
        'Mismo comprobante',
        'Mismo código de operación',
        'Mismo monto',
        'Mismo medio de pago',
        'Misma moneda',
        'Hora cercana',
        'Mismo destinatario',
      ]);
    });

    // Test M: unknown duplicate signal is not rendered as raw technical code
    it('omits unknown duplicate signals and does not expose technical code (Test M)', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-dup-unknown',
        type: 'POSSIBLE_DUPLICATE_PAYMENT',
        status: 'OPEN',
        sale_id: null,
        payment_id: 'pay-1',
        related_payment_id: 'pay-2',
        expected_amount: null,
        observed_amount: '50.0000',
        currency: 'PEN',
        details: {
          reason_code: 'ACTIVE_DUPLICATE_CANDIDATE',
          signals: [
            'SAME_AMOUNT',
            'SOME_UNKNOWN_FUTURE_SIGNAL_CODE',
            'INTERNAL_FLAG_XYZ',
          ],
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.signals).toEqual(['Mismo monto']);
      expect(parsed.signals).not.toContain('SOME_UNKNOWN_FUTURE_SIGNAL_CODE');
      expect(parsed.signals).not.toContain('INTERNAL_FLAG_XYZ');
    });

    it('correctly parses anomaly with resolution data', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-res-1',
        type: 'PAYMENT_AMOUNT_MISMATCH',
        status: 'RESOLVED',
        sale_id: 'sale-1',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '100.0000',
        observed_amount: '80.0000',
        currency: 'PEN',
        details: {},
        created_at: '2026-09-10T20:00:01Z',
        resolution: {
          id: 'res-1',
          anomaly_id: 'anom-res-1',
          resolved_by_membership_id: 'mem-123',
          resolved_at: '2026-09-16T22:00:00Z',
          reason: 'Diferencia de S/ 20 compensada por propina autorizada',
        },
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.isResolved).toBe(true);
      expect(parsed.resolutionReason).toBe('Diferencia de S/ 20 compensada por propina autorizada');
      expect(parsed.resolvedAt).toBe('2026-09-16T22:00:00Z');
      expect(parsed.resolvedByMembershipId).toBe('mem-123');
    });

    it('identifies open anomaly without resolution as not resolved', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-open-1',
        type: 'SALE_WITHOUT_PAYMENT',
        status: 'OPEN',
        sale_id: 'sale-2',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '50.0000',
        observed_amount: null,
        currency: 'PEN',
        details: {},
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.isResolved).toBe(false);
      expect(parsed.resolutionReason).toBeNull();
      expect(parsed.resolvedAt).toBeNull();
      expect(parsed.resolvedByMembershipId).toBeNull();
    });
  });
});
