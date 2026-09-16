import { describe, expect, it } from 'vitest';
import {
  extractGenericReceipt,
  ReceiptOcrPayload,
} from './generic-receipt-extractor';

describe('extractGenericReceipt', () => {
  it('extracts standard Yape receipt with high confidence', () => {
    const payload: ReceiptOcrPayload = {
      parsedText: `
        ¡Yapeaste!
        S/ 25.00
        Para: MARIA FERNANDA LOPEZ
        Número de operación: 94817263
        14 set 2026 - 11:42 am
        Destino: Yape
      `,
    };

    const result = extractGenericReceipt(payload);

    expect(result.payment_method?.value).toBe('YAPE');
    expect(result.payment_method?.confidence).toBeGreaterThanOrEqual(95);

    expect(result.amount?.value).toBe('25.00');
    expect(result.amount?.confidence).toBeGreaterThanOrEqual(90);

    expect(result.currency?.value).toBe('PEN');

    expect(result.operation_code?.value).toBe('94817263');
    expect(result.operation_code?.confidence).toBeGreaterThanOrEqual(90);

    expect(result.counterparty?.value).toContain('MARIA FERNANDA LOPEZ');
    expect(result.occurred_at?.value).toContain('2026-09-14');
    expect(result.hasGaps).toBe(false);
    expect(result.overallConfidence).toBeGreaterThanOrEqual(85);
  });

  it('extracts standard Plin receipt', () => {
    const payload: ReceiptOcrPayload = {
      parsedText: `
        Transferencia exitosa
        PLIN
        Enviaste a: CARLOS EDUARDO RAMOS
        Monto: S/ 150.50
        Nro. op: 88723412
        14/09/2026 15:30
      `,
    };

    const result = extractGenericReceipt(payload);

    expect(result.payment_method?.value).toBe('PLIN');
    expect(result.amount?.value).toBe('150.50');
    expect(result.operation_code?.value).toBe('88723412');
    expect(result.counterparty?.value).toContain('CARLOS EDUARDO RAMOS');
    expect(result.occurred_at?.value).toBe('2026-09-14 15:30');
    expect(result.hasGaps).toBe(false);
  });

  it('extracts generic bank transfer receipt without Yape/Plin dependency', () => {
    const payload: ReceiptOcrPayload = {
      parsedText: `
        BANCO DE CREDITO BCP
        Constancia de Transferencia
        Importe: S/ 480.00
        Destinatario: DISTRIBUIDORA LIMA S.A.C.
        Operación: 00412891
        Fecha: 14/09/2026 09:15:22
      `,
    };

    const result = extractGenericReceipt(payload);

    expect(result.payment_method?.value).toBe('BANK_TRANSFER');
    expect(result.amount?.value).toBe('480.00');
    expect(result.operation_code?.value).toBe('00412891');
    expect(result.counterparty?.value).toContain('DISTRIBUIDORA LIMA S.A.C.');
    expect(result.hasGaps).toBe(false);
  });

  it('extracts from unknown receipt with minimal fields without inventing values', () => {
    const payload: ReceiptOcrPayload = {
      parsedText: `
        COMPROBANTE DE PAGO
        TOTAL: 75.00
        REF: 991204
      `,
    };

    const result = extractGenericReceipt(payload);

    expect(result.payment_method).toBeUndefined(); // Never invented!
    expect(result.amount?.value).toBe('75.00');
    expect(result.currency?.value).toBe('PEN');
    expect(result.operation_code?.value).toBe('991204');
    expect(result.counterparty).toBeUndefined(); // Never invented!
    expect(result.hasGaps).toBe(false);
  });

  it('flags hasGaps when amount or operation_code is missing', () => {
    const payload: ReceiptOcrPayload = {
      parsedText: `
        Comprobante borroso
        Hola Juan
        Gracias por su compra
      `,
    };

    const result = extractGenericReceipt(payload);

    expect(result.amount).toBeUndefined();
    expect(result.operation_code).toBeUndefined();
    expect(result.hasGaps).toBe(true);
    expect(result.overallConfidence).toBe(0);
  });

  it('extracts operation code from spatial words when on adjacent positions', () => {
    const payload: ReceiptOcrPayload = {
      parsedText: 'Operación 77441122\nS/ 10.00',
      words: [
        { text: 'Operación', left: 50, top: 100, width: 60, height: 20 },
        { text: '77441122', left: 120, top: 100, width: 80, height: 20 },
        { text: 'S/', left: 50, top: 150, width: 20, height: 20 },
        { text: '10.00', left: 75, top: 150, width: 40, height: 20 },
      ],
    };

    const result = extractGenericReceipt(payload);

    expect(result.amount?.value).toBe('10.00');
    expect(result.operation_code?.value).toBe('77441122');
    expect(result.hasGaps).toBe(false);
  });

  it.each([
    ['S/45', 'PEN'],
    ['S/ 45', 'PEN'],
    ['S/.45', 'PEN'],
    ['S/ 45.00', 'PEN'],
    ['PEN 45', 'PEN'],
    ['USD 45', 'USD'],
    ['$45', 'USD'],
  ])('normalizes the explicit whole currency amount %s', (amountLine, currency) => {
    const result = extractGenericReceipt({
      parsedText: `${amountLine}\nOperación: 19667953`,
    });

    expect(result.amount?.value).toBe('45.00');
    expect(result.currency?.value).toBe(currency);
  });

  it('accepts a whole amount after a strong semantic label', () => {
    const result = extractGenericReceipt({
      parsedText: 'Monto: 45\nOperación: 19667953',
    });

    expect(result.amount?.value).toBe('45.00');
  });

  it('extracts an unlabeled masked counterparty adjacent to a whole Yape amount', () => {
    const result = extractGenericReceipt({
      parsedText: `
        ¡Yapeaste!
        S/ 45
        J*** P****
        Número de operación
        19667953
      `,
    });

    expect(result.payment_method?.value).toBe('YAPE');
    expect(result.amount?.value).toBe('45.00');
    expect(result.counterparty?.value).toBe('J*** P****');
    expect(result.operation_code?.value).toBe('19667953');
    expect(result.hasGaps).toBe(false);
  });

  it('extracts an adjacent business counterparty without depending on Yape', () => {
    const result = extractGenericReceipt({
      parsedText: `
        Transferencia exitosa
        PEN 125
        COMERCIAL A*** S.A.C.
        Operación: 19667953
      `,
    });

    expect(result.amount?.value).toBe('125.00');
    expect(result.counterparty?.value).toBe('COMERCIAL A*** S.A.C.');
  });

  it('does not interpret an arbitrary standalone integer as an amount', () => {
    const result = extractGenericReceipt({
      parsedText: 'COMPROBANTE\n45\nOperación: 19667953',
    });

    expect(result.amount).toBeUndefined();
    expect(result.operation_code?.value).toBe('19667953');
  });

  it('does not treat operation metadata after an amount as a counterparty', () => {
    const result = extractGenericReceipt({
      parsedText: 'S/ 45\nNúmero de operación\n19667953',
    });

    expect(result.counterparty).toBeUndefined();
  });

  it.each([
    'Yape',
    '14/09/2026 15:30',
    'Celular: 987 654 321',
    'Código de seguridad: AB12CD',
    'Destino: Yape',
    '19667953',
  ])('rejects adjacent receipt metadata as a counterparty: %s', (metadataLine) => {
    const result = extractGenericReceipt({
      parsedText: `S/ 45\n${metadataLine}`,
    });

    expect(result.counterparty).toBeUndefined();
  });

  it.each(['S / 45', 'S | 45'])(
    'tolerates OCR spacing/noise in a soles prefix: %s',
    (amountLine) => {
      const result = extractGenericReceipt({
        parsedText: `¡Yapeaste!\n${amountLine}\nMax Med*\nNro. de operación: 19667953`,
      });

      expect(result.payment_method?.value).toBe('YAPE');
      expect(result.amount?.value).toBe('45.00');
      expect(result.currency?.value).toBe('PEN');
    }
  );

  it.each(['45', 'S 45', '5 / 45'])(
    'recovers a Yape whole amount when OCR drops or deforms the currency prefix: %s',
    (amountLine) => {
      const result = extractGenericReceipt({
        parsedText: `
          yape
          ¡Yapeaste!
          Compartir
          ${amountLine}
          Max Med*
          15 ago. 2026 | 03:45 p. m.
          CÓDIGO DE SEGURIDAD
          953
          Nro. de celular
          *** *** 729
          Destino
          Yape
          Nro. de operación
          19667953
        `,
      });

      expect(result.payment_method?.value).toBe('YAPE');
      expect(result.amount?.value).toBe('45.00');
      expect(result.operation_code?.value).toBe('19667953');
      expect(result.currency?.value).toBe('PEN');
    }
  );

  it('does not promote a Yape security code to amount when the amount is absent', () => {
    const result = extractGenericReceipt({
      parsedText: `
        yape
        ¡Yapeaste!
        Max Med*
        15 ago. 2026 | 03:45 p. m.
        CÓDIGO DE SEGURIDAD
        953
        Destino
        Yape
        Nro. de operación
        19667953
      `,
    });

    expect(result.payment_method?.value).toBe('YAPE');
    expect(result.amount).toBeUndefined();
    expect(result.operation_code?.value).toBe('19667953');
  });
});
