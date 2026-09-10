import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_STATUS_LABELS,
  OCR_DISCLAIMER_COPY,
  OCR_LOAD_ERROR_COPY,
  OCR_OFFLINE_COPY,
  OCR_ORIGINAL_READ_COPY,
  OCR_TIMEOUT_COPY,
  formatConfidence,
  getConfidenceLevel,
  getEvidenceStatusLabel,
  getSafeExtractionErrorMessage,
} from './ocr-presentation';

describe('OCR Presentation Domain', () => {
  describe('Confidence presentation rules', () => {
    it('should map confidence >= 85 to Alta', () => {
      expect(getConfidenceLevel(85)).toBe('Alta');
      expect(getConfidenceLevel(92)).toBe('Alta');
      expect(getConfidenceLevel(100)).toBe('Alta');
    });

    it('should map confidence >= 60 and < 85 to Media', () => {
      expect(getConfidenceLevel(84)).toBe('Media');
      expect(getConfidenceLevel(75)).toBe('Media');
      expect(getConfidenceLevel(60)).toBe('Media');
    });

    it('should map confidence < 60 to Baja', () => {
      expect(getConfidenceLevel(59)).toBe('Baja');
      expect(getConfidenceLevel(48)).toBe('Baja');
      expect(getConfidenceLevel(0)).toBe('Baja');
    });

    it('should format confidence string correctly with level and percentage', () => {
      expect(formatConfidence(85)).toBe('Alta · 85%');
      expect(formatConfidence(84)).toBe('Media · 84%');
      expect(formatConfidence(60)).toBe('Media · 60%');
      expect(formatConfidence(59)).toBe('Baja · 59%');
    });
  });

  describe('Evidence status labels', () => {
    it('should return exact Spanish copy for all EvidenceStatus lifecycle states', () => {
      expect(getEvidenceStatusLabel('UPLOADED')).toBe('Comprobante recibido');
      expect(getEvidenceStatusLabel('PROCESSING')).toBe('Analizando comprobante...');
      expect(getEvidenceStatusLabel('EXTRACTED')).toBe('Comprobante analizado');
      expect(getEvidenceStatusLabel('FAILED')).toBe('No pudimos leer este comprobante');
      expect(getEvidenceStatusLabel('REVIEWED')).toBe('Comprobante revisado');
    });
  });

  describe('Safe error mapping for FAILED extraction', () => {
    it('should map OCR_NO_TEXT to readable copy', () => {
      expect(getSafeExtractionErrorMessage('OCR_NO_TEXT')).toBe(
        'No encontramos texto legible en la imagen.'
      );
    });

    it('should map OCR engine/timeout errors to safe copy', () => {
      expect(getSafeExtractionErrorMessage('OCR_TIMEOUT')).toBe(
        'No pudimos analizar el comprobante en este momento.'
      );
      expect(getSafeExtractionErrorMessage('OCR_ENGINE_ERROR')).toBe(
        'No pudimos analizar el comprobante en este momento.'
      );
      expect(getSafeExtractionErrorMessage('OCR_ENGINE_UNAVAILABLE')).toBe(
        'No pudimos analizar el comprobante en este momento.'
      );
    });

    it('should map storage and integrity errors to safe copy', () => {
      expect(getSafeExtractionErrorMessage('STORAGE_HASH_MISMATCH')).toBe(
        'No pudimos validar el archivo del comprobante.'
      );
      expect(getSafeExtractionErrorMessage('STORAGE_OBJECT_NOT_FOUND')).toBe(
        'No pudimos validar el archivo del comprobante.'
      );
      expect(getSafeExtractionErrorMessage('INVALID_FINAL_STORAGE_KEY')).toBe(
        'No pudimos validar el archivo del comprobante.'
      );
    });

    it('should map unknown or missing error codes to default safe copy', () => {
      expect(getSafeExtractionErrorMessage(null)).toBe(
        'No pudimos analizar el comprobante en este momento.'
      );
      expect(getSafeExtractionErrorMessage(undefined)).toBe(
        'No pudimos analizar el comprobante en este momento.'
      );
      expect(getSafeExtractionErrorMessage('UNKNOWN_CODE')).toBe(
        'No pudimos analizar el comprobante en este momento.'
      );
    });
  });

  describe('Financial Invariants in Copy', () => {
    it('should never contain confirmation claims in labels or copy', () => {
      const allCopies = [
        ...Object.values(EVIDENCE_STATUS_LABELS),
        OCR_DISCLAIMER_COPY,
        OCR_TIMEOUT_COPY,
        OCR_OFFLINE_COPY,
        OCR_LOAD_ERROR_COPY,
        OCR_ORIGINAL_READ_COPY,
        getSafeExtractionErrorMessage('OCR_NO_TEXT'),
        getSafeExtractionErrorMessage('OCR_TIMEOUT'),
        getSafeExtractionErrorMessage('STORAGE_HASH_MISMATCH'),
      ];

      for (const text of allCopies) {
        expect(text.toLowerCase()).not.toContain('pago confirmado');
        expect(text.toLowerCase()).not.toContain('fondos confirmados');
        expect(text.toLowerCase()).not.toContain('banco verificado');
        expect(text.toLowerCase()).not.toContain('yape confirmado');
        expect(text.toLowerCase()).not.toContain('plin confirmado');
        expect(text.toLowerCase()).not.toContain('banco verificó');
      }
    });

    it('should have exact copy for load error and original read', () => {
      expect(OCR_LOAD_ERROR_COPY).toBe(
        'El análisis terminó, pero no pudimos cargar el resultado.'
      );
      expect(OCR_ORIGINAL_READ_COPY).toBe('Lectura OCR original');
    });

    it('should have exact disclaimer copy for overall confidence', () => {
      expect(OCR_DISCLAIMER_COPY).toBe(
        'Es una estimación de lectura del comprobante, no una confirmación del pago.'
      );
    });
  });
});
