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
      expect(ANOMALY_TITLE_MAP.PAYMENT_AMOUNT_MISMATCH).toBe('El monto del comprobante no coincide');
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

    it('formats PAYMENT_AMOUNT_MISMATCH with evidence review source', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-2',
        type: 'PAYMENT_AMOUNT_MISMATCH',
        status: 'OPEN',
        sale_id: null,
        payment_id: 'pay-456',
        related_payment_id: null,
        expected_amount: '50.0000',
        observed_amount: '40.0000',
        currency: 'PEN',
        details: {
          source: 'HUMAN_REVIEW',
          evidence_id: 'ev-789',
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('El monto del comprobante no coincide');
      expect(parsed.observedLabel).toBe('Pago registrado');
      expect(parsed.observedDisplay).toBe('S/ 40.00');
      expect(parsed.expectedLabel).toBe('Comprobante revisado');
      expect(parsed.expectedDisplay).toBe('S/ 50.00');
      expect(parsed.sourceLabel).toBe('Revisión manual de comprobante');
      expect(parsed.evidenceId).toBe('ev-789');
      expect(parsed.paymentId).toBe('pay-456');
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

    it('formats POSSIBLE_DUPLICATE_PAYMENT never claiming confirmed fraud', () => {
      const anomaly: ReconciliationAnomalyRead = {
        id: 'anom-4',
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
          signals: ['AMOUNT', 'METHOD'],
        },
        created_at: '2026-09-10T20:00:01Z',
      };

      const parsed = parseAnomalyForDisplay(anomaly);
      expect(parsed.title).toBe('Posible pago duplicado');
      expect(parsed.explanation).not.toContain('fraude');
      expect(parsed.explanation).not.toContain('estafa');
      expect(parsed.signals).toContain('Mismo monto');
      expect(parsed.signals).toContain('Mismo medio de pago');
      expect(parsed.relatedPaymentId).toBe('pay-2');
    });
  });
});
