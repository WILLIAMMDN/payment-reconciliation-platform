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
});
