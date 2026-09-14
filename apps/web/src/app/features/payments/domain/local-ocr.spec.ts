import { describe, expect, it } from 'vitest';

import { parseLocalOcrText } from './local-ocr';

describe('local evidence OCR parser', () => {
  it('extracts conservative Yape suggestions from representative text', () => {
    const result = parseLocalOcrText(`
      YAPE
      Pagaste a Bodega Medina
      S/. 9.92
      05 abr. 2024 | 11:31 p.m.
      Nro. de operaci?n 26101992
    `);

    expect(result.payment_method?.value).toBe('YAPE');
    expect(result.amount?.value).toBe('9.92');
    expect(result.currency?.value).toBe('PEN');
    expect(result.operation_code?.value).toBe('26101992');
    expect(result.recipient?.value).toBe('Bodega Medina');
    expect(result.occurred_at?.value).toBe('2024-04-05T23:31:00-05:00');
    expect(result.hasCriticalGaps).toBe(false);
  });

  it('normalizes whole-sol Yape amounts shown without decimal cents', () => {
    const result = parseLocalOcrText(`
      Yape
      ¡Te yapearon!
      S/ 25
      Amanda Rod*
      05 abr. 2024 | 11:31 p. m.
      Nro. de operación 26101992
    `);

    expect(result.payment_method?.value).toBe('YAPE');
    expect(result.amount?.value).toBe('25.00');
    expect(result.currency?.value).toBe('PEN');
    expect(result.operation_code?.value).toBe('26101992');
    expect(result.occurred_at?.value).toBe('2024-04-05T23:31:00-05:00');
  });

  it('classifies Plin and supports comma decimal formatting', () => {
    const result = parseLocalOcrText(`
      PLIN
      Enviado a: Comercio Uno
      Monto S/ 1.234,50
      Operación: PL-883190
    `);

    expect(result.payment_method?.value).toBe('PLIN');
    expect(result.amount?.value).toBe('1234.50');
    expect(result.currency?.value).toBe('PEN');
    expect(result.operation_code?.value).toBe('PL-883190');
    expect(result.recipient?.value).toBe('Comercio Uno');
  });

  it('classifies an explicit bank-transfer receipt without guessing from operation text alone', () => {
    expect(parseLocalOcrText('Constancia de transferencia exitosa\nUSD 15.40').payment_method?.value)
      .toBe('BANK_TRANSFER');
    expect(parseLocalOcrText('Nro. de operación 26101992').payment_method).toBeNull();
  });

  it('never invents an amount from unlabeled noisy numbers', () => {
    const result = parseLocalOcrText(`
      YAPE
      999 888 777
      26101992
      05 04 2024 11 31
      batería 92
    `);

    expect(result.amount).toBeNull();
    expect(result.currency).toBeNull();
    expect(result.operation_code).toBeNull();
    expect(result.hasCriticalGaps).toBe(true);
  });

  it('does not choose a method when competing strong wallet cues are present', () => {
    expect(parseLocalOcrText('Yape o Plin\nS/ 9.92').payment_method).toBeNull();
  });
});
