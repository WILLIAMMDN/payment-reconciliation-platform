import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { HttpPaymentsRepository } from './http-payments.repository';
import { PaymentsApiService } from './payments-api.service';
import { SalesApiService } from '../../sales/data-access/sales-api.service';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { CashPaymentRead } from './payments-http.models';

describe('HttpPaymentsRepository', () => {
  let repository: HttpPaymentsRepository;
  let paymentsApiMock: {
    recordPayment: ReturnType<typeof vi.fn>;
    requestUploadIntent: ReturnType<typeof vi.fn>;
    uploadToPresignedUrl: ReturnType<typeof vi.fn>;
    finalizeEvidence: ReturnType<typeof vi.fn>;
    listEvidence: ReturnType<typeof vi.fn>;
    getEvidenceExtraction: ReturnType<typeof vi.fn>;
    createEvidenceViewIntent: ReturnType<typeof vi.fn>;
    listEvidenceReviews: ReturnType<typeof vi.fn>;
    submitEvidenceReview: ReturnType<typeof vi.fn>;
    listPayments: ReturnType<typeof vi.fn>;
    listDuplicateCandidates: ReturnType<typeof vi.fn>;
    getPayment: ReturnType<typeof vi.fn>;
  };
  let cashRepoMock: {
    refreshCashPosition: ReturnType<typeof vi.fn>;
  };
  let salesApiMock: {
    listSales: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    paymentsApiMock = {
      recordPayment: vi.fn(),
      requestUploadIntent: vi.fn(),
      uploadToPresignedUrl: vi.fn(),
      finalizeEvidence: vi.fn(),
      listEvidence: vi.fn(),
      getEvidenceExtraction: vi.fn(),
      createEvidenceViewIntent: vi.fn(),
      listEvidenceReviews: vi.fn(),
      submitEvidenceReview: vi.fn(),
      listPayments: vi.fn(),
      listDuplicateCandidates: vi.fn(),
      getPayment: vi.fn(),
    };

    salesApiMock = {
      listSales: vi.fn().mockReturnValue(of([])),
    };

    cashRepoMock = {
      refreshCashPosition: vi.fn().mockResolvedValue(null),
    };

    TestBed.configureTestingModule({
      providers: [
        HttpPaymentsRepository,
        { provide: PaymentsApiService, useValue: paymentsApiMock },
        { provide: SalesApiService, useValue: salesApiMock },
        { provide: CashRepository, useValue: cashRepoMock },
      ],
    });

    repository = TestBed.inject(HttpPaymentsRepository);
  });

  it('should record cash payment and refresh backend cash position', async () => {
    const mockPaymentRead: CashPaymentRead = {
      id: 'pay-uuid-1',
      business_id: 'biz-uuid-1',
      shift_id: 'shift-uuid-1',
      created_by_user_id: 'user-uuid-1',
      method: 'CASH',
      amount: '50.00',
      currency: 'PEN',
      verification_status: 'RECORDED',
      occurred_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:00:00Z',
      allocation: {
        payment_id: 'pay-uuid-1',
        sale_id: 'sale-uuid-1',
        allocated_amount: '50.00',
        currency: 'PEN',
      },
    };

    paymentsApiMock.recordPayment.mockReturnValue(of(mockPaymentRead));

    const result = await repository.recordCashPayment(
      'sale-uuid-1',
      'VTA-1001',
      '50.00',
      'PEN',
      'key-pay-001'
    );

    expect(result.id).toBe('pay-uuid-1');
    expect(result.method).toBe('CASH');
    expect(result.amount).toBe('50.00');

    // Requirement: verify backend cash-position reload is triggered for cash
    expect(cashRepoMock.refreshCashPosition).toHaveBeenCalled();
  });

  it('should record digital payment without altering cash position', async () => {
    const mockDigitalPayment: CashPaymentRead = {
      id: 'pay-uuid-2',
      business_id: 'biz-uuid-1',
      shift_id: 'shift-uuid-1',
      created_by_user_id: 'user-uuid-1',
      method: 'YAPE',
      amount: '25.00',
      currency: 'PEN',
      verification_status: 'RECORDED',
      occurred_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:00:00Z',
      allocation: {
        payment_id: 'pay-uuid-2',
        sale_id: 'sale-uuid-2',
        allocated_amount: '25.00',
        currency: 'PEN',
      },
    };

    paymentsApiMock.recordPayment.mockReturnValue(of(mockDigitalPayment));

    const result = await repository.recordPayment(
      'sale-uuid-2',
      'VTA-1002',
      '25.00',
      'PEN',
      'YAPE',
      'key-pay-002'
    );

    expect(result.id).toBe('pay-uuid-2');
    expect(result.method).toBe('YAPE');
    expect(result.reference).toBe('Pago digital registrado');

    // Drawer isolation: digital payments must NOT refresh or affect physical drawer
    expect(cashRepoMock.refreshCashPosition).not.toHaveBeenCalled();
  });

  it('should handle evidence upload intent, direct PUT, and finalization', async () => {
    const intentResponse = {
      storage_key: 'business/biz-1/payments/pay-uuid-2/staging/uuid-1.jpg',
      upload_url: 'http://localhost:9000/payment-evidence',
      upload_fields: { key: 'business/biz-1/payments/pay-uuid-2/staging/uuid-1.jpg' },
      expires_at: '2026-09-09T10:15:00Z',
      required_headers: { 'Content-Type': 'image/jpeg' },
    };
    paymentsApiMock.requestUploadIntent.mockReturnValue(of(intentResponse));
    paymentsApiMock.uploadToPresignedUrl.mockReturnValue(of(undefined));

    const finalizeResponse = {
      id: 'evi-1',
      business_id: 'biz-1',
      payment_id: 'pay-uuid-2',
      storage_key: 'business/biz-1/payments/pay-uuid-2/evidence/uuid-final.jpg',
      sha256: 'a'.repeat(64),
      mime_type: 'image/jpeg',
      size_bytes: 1234,
      evidence_type: 'PAYMENT_RECEIPT' as const,
      capture_source: 'CAMERA' as const,
      status: 'UPLOADED' as const,
      captured_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:01:00Z',
    };
    paymentsApiMock.finalizeEvidence.mockReturnValue(of(finalizeResponse));

    const intent = await repository.requestUploadIntent('pay-uuid-2', 'image/jpeg', 1234, 'CAMERA');
    expect(intent.storage_key).toBe(intentResponse.storage_key);

    const blob = new Blob(['mock-data'], { type: 'image/jpeg' });
    await repository.uploadToPresignedUrl(
      intent.upload_url,
      blob,
      'image/jpeg',
      intent.upload_fields
    );
    expect(paymentsApiMock.uploadToPresignedUrl).toHaveBeenCalledWith(
      intent.upload_url,
      blob,
      'image/jpeg',
      intent.upload_fields,
      undefined
    );

    const finalized = await repository.finalizeEvidence('pay-uuid-2', {
      storage_key: intent.storage_key,
      sha256: 'a'.repeat(64),
      mime_type: 'image/jpeg',
      size_bytes: 1234,
      evidence_type: 'PAYMENT_RECEIPT',
      capture_source: 'CAMERA',
      captured_at: '2026-09-09T10:00:00Z',
    });
    expect(finalized.status).toBe('UPLOADED');
    expect(finalized.id).toBe('evi-1');
  });

  it('should call api listEvidence and return evidence array', async () => {
    const mockList = [
      {
        id: 'evi-1',
        business_id: 'biz-1',
        payment_id: 'pay-uuid-2',
        storage_key: 'key-1',
        sha256: 'a'.repeat(64),
        mime_type: 'image/jpeg',
        size_bytes: 1234,
        evidence_type: 'PAYMENT_RECEIPT' as const,
        capture_source: 'CAMERA' as const,
        status: 'EXTRACTED' as const,
        captured_at: '2026-09-09T10:00:00Z',
        created_at: '2026-09-09T10:01:00Z',
      },
    ];
    paymentsApiMock.listEvidence.mockReturnValue(of(mockList));

    const result = await repository.listEvidence('pay-uuid-2');
    expect(result).toEqual(mockList);
    expect(paymentsApiMock.listEvidence).toHaveBeenCalledWith('pay-uuid-2');
  });

  it('should call api getEvidenceExtraction and return extraction result', async () => {
    const mockExtraction = {
      evidence_id: 'evi-1',
      status: 'EXTRACTED' as const,
      engine: 'tesseract',
      engine_version: '5.3.0',
      fields: {
        payment_method: { value: 'YAPE', confidence: 96 },
        amount: { value: '50.00', confidence: 94 },
        currency: { value: 'PEN', confidence: 94 },
        operation_code: { value: '123456789', confidence: 91 },
        recipient: { value: 'Comercial ABC', confidence: 82 },
        occurred_at: { value: '2026-09-09T20:10:00Z', confidence: 88 },
      },
      overall_confidence: 87,
      error_code: null,
      created_at: '2026-09-09T10:01:00Z',
      completed_at: '2026-09-09T10:01:03Z',
    };
    paymentsApiMock.getEvidenceExtraction.mockReturnValue(of(mockExtraction));

    const result = await repository.getEvidenceExtraction('pay-uuid-2', 'evi-1');
    expect(result).toEqual(mockExtraction);
    expect(paymentsApiMock.getEvidenceExtraction).toHaveBeenCalledWith('pay-uuid-2', 'evi-1');
  });

  it('should call api createEvidenceViewIntent and return response', async () => {
    const mockIntent = {
      read_url: 'http://localhost:9000/view/receipt.jpg',
      expires_at: '2026-09-10T16:05:00Z',
    };
    paymentsApiMock.createEvidenceViewIntent.mockReturnValue(of(mockIntent));

    const result = await repository.createEvidenceViewIntent('pay-uuid-2', 'evi-1');
    expect(result).toEqual(mockIntent);
    expect(paymentsApiMock.createEvidenceViewIntent).toHaveBeenCalledWith('pay-uuid-2', 'evi-1');
  });

  it('should call api listEvidenceReviews and return reviews list', async () => {
    const mockReviews = [
      {
        review_id: 'rev-1',
        evidence_id: 'evi-1',
        extraction_id: 'ext-1',
        revision: 1,
        corrections: { amount: '45.00' },
        effective_fields: {
          payment_method: { value: 'YAPE', source: 'OCR', ocr_confidence: 90 },
          amount: { value: '45.00', source: 'HUMAN_REVIEW', ocr_confidence: 70 },
          currency: { value: 'PEN', source: 'OCR', ocr_confidence: 90 },
          operation_code: { value: '001', source: 'OCR', ocr_confidence: 80 },
          recipient: { value: null, source: 'OCR', ocr_confidence: null },
          occurred_at: { value: null, source: 'OCR', ocr_confidence: null },
        },
        reason: 'Monto corregido',
        reviewed_by_user_id: 'user-1',
        created_at: '2026-09-10T16:00:00Z',
      },
    ];
    paymentsApiMock.listEvidenceReviews.mockReturnValue(of(mockReviews));

    const result = await repository.listEvidenceReviews('pay-uuid-2', 'evi-1');
    expect(result).toEqual(mockReviews);
    expect(paymentsApiMock.listEvidenceReviews).toHaveBeenCalledWith('pay-uuid-2', 'evi-1');
  });

  it('should call api submitEvidenceReview with stable idempotency key', async () => {
    const payload = {
      corrections: { amount: '45.00' },
      reason: 'Monto corregido',
    };
    const mockReview = {
      review_id: 'rev-1',
      evidence_id: 'evi-1',
      extraction_id: 'ext-1',
      revision: 1,
      corrections: { amount: '45.00' },
      effective_fields: {
        payment_method: { value: 'YAPE', source: 'OCR' as const, ocr_confidence: 90 },
        amount: { value: '45.00', source: 'HUMAN_REVIEW' as const, ocr_confidence: 70 },
        currency: { value: 'PEN', source: 'OCR' as const, ocr_confidence: 90 },
        operation_code: { value: '001', source: 'OCR' as const, ocr_confidence: 80 },
        recipient: { value: null, source: 'OCR' as const, ocr_confidence: null },
        occurred_at: { value: null, source: 'OCR' as const, ocr_confidence: null },
      },
      reason: 'Monto corregido',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    };
    paymentsApiMock.submitEvidenceReview.mockReturnValue(of(mockReview));

    const result = await repository.submitEvidenceReview('pay-uuid-2', 'evi-1', payload, 'key-rev-1');
    expect(result).toEqual(mockReview);
    expect(paymentsApiMock.submitEvidenceReview).toHaveBeenCalledWith(
      'pay-uuid-2',
      'evi-1',
      payload,
      'key-rev-1'
    );
  });

  it('should load payments and resolve saleNumber authoritatively from sales list', async () => {
    const mockPayments = [
      {
        id: 'pay-1',
        business_id: 'biz-1',
        shift_id: 'shift-1',
        created_by_user_id: 'user-1',
        method: 'YAPE',
        amount: '25.00',
        currency: 'PEN',
        verification_status: 'RECORDED',
        occurred_at: '2026-09-09T10:00:00Z',
        created_at: '2026-09-09T10:00:00Z',
        duplicate_status: 'NONE',
        allocation: {
          payment_id: 'pay-1',
          sale_id: 'sale-999',
          allocated_amount: '25.00',
          currency: 'PEN',
        },
      },
    ];

    const mockSales = [
      {
        id: 'sale-999',
        business_id: 'biz-1',
        branch_id: 'b-1',
        register_id: 'r-1',
        shift_id: 'shift-1',
        sale_number: 'VTA-9999',
        total_amount: '25.00',
        currency: 'PEN',
        status: 'RECORDED',
        created_by_user_id: 'user-1',
        occurred_at: '2026-09-09T10:00:00Z',
        created_at: '2026-09-09T10:00:00Z',
      },
    ];

    paymentsApiMock.listPayments.mockReturnValue(of(mockPayments));
    salesApiMock.listSales.mockReturnValue(of(mockSales));

    const payments = await repository.loadPayments();
    expect(payments.length).toBe(1);
    expect(payments[0].id).toBe('pay-1');
    expect(payments[0].saleId).toBe('sale-999');
    expect(payments[0].saleNumber).toBe('VTA-9999');
  });
});
