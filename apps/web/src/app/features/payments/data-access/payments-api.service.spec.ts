import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { PaymentsApiService } from './payments-api.service';
import { CashPaymentCreateRequest, CashPaymentRead } from './payments-http.models';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('PaymentsApiService', () => {
  let service: PaymentsApiService;
  let httpMock: HttpTestingController;

  const mockConfig: AppConfig = {
    appName: 'Test App',
    appVersion: '1.0.0',
    environment: 'development',
    apiBaseUrl: '/api/v1',
    telemetryEnabled: false,
    devContext: {
      defaultBusinessId: '00000000-0000-0000-0000-000000000001',
      defaultUserId: '00000000-0000-0000-0000-000000000002',
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        PaymentsApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(PaymentsApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should post cash payment with exact decimal string and Idempotency-Key header', () => {
    const payload: CashPaymentCreateRequest = {
      sale_id: '018f01b5-d2f5-780a-80ba-45bb21b758d8',
      method: 'CASH',
      amount: '150.50',
      currency: 'PEN',
    };

    const idempotencyKey = 'key-cash-pay-123';

    const mockResponse: CashPaymentRead = {
      id: 'pay-uuid-777',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      method: 'CASH',
      amount: '150.50',
      currency: 'PEN',
      verification_status: 'RECORDED',
      occurred_at: '2026-09-09T10:05:00Z',
      created_at: '2026-09-09T10:05:00Z',
      allocation: {
        payment_id: 'pay-uuid-777',
        sale_id: payload.sale_id,
        allocated_amount: '150.50',
        currency: 'PEN',
      },
    };

    service.recordCashPayment(payload, idempotencyKey).subscribe((res) => {
      expect(res.id).toBe('pay-uuid-777');
      expect(res.verification_status).toBe('RECORDED');
      expect(res.allocation).not.toBeNull();
      expect(res.allocation?.allocated_amount).toBe('150.50');
    });

    const req = httpMock.expectOne('/api/v1/payments');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);

    // Verify strict contract: NO shift_id, NO source
    expect(req.request.body).not.toHaveProperty('shift_id');
    expect(req.request.body).not.toHaveProperty('source');
    expect(typeof req.request.body.amount).toBe('string');
    expect(req.request.body.amount).toBe('150.50');
    expect(req.request.body.method).toBe('CASH');

    req.flush(mockResponse, { status: 201, statusText: 'Created' });
  });

  it('should reuse the exact same Idempotency-Key on retry of payment', () => {
    const payload: CashPaymentCreateRequest = {
      sale_id: '018f01b5-d2f5-780a-80ba-45bb21b758d8',
      method: 'CASH',
      amount: '150.50',
      currency: 'PEN',
    };

    const idempotencyKey = 'key-pay-stable-retry';

    // First attempt fails
    service.recordCashPayment(payload, idempotencyKey).subscribe({
      error: (err) => expect(err.status).toBe(504),
    });

    const req1 = httpMock.expectOne('/api/v1/payments');
    expect(req1.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    req1.flush('Timeout', { status: 504, statusText: 'Gateway Timeout' });

    // Second attempt sends the exact same key
    service.recordCashPayment(payload, idempotencyKey).subscribe((res) => {
      expect(res.verification_status).toBe('RECORDED');
    });

    const req2 = httpMock.expectOne('/api/v1/payments');
    expect(req2.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    req2.flush({
      id: 'pay-uuid-777',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      method: 'CASH',
      amount: '150.50',
      currency: 'PEN',
      verification_status: 'RECORDED',
      occurred_at: '2026-09-09T10:05:00Z',
      created_at: '2026-09-09T10:05:00Z',
      allocation: {
        payment_id: 'pay-uuid-777',
        sale_id: payload.sale_id,
        allocated_amount: '150.50',
        currency: 'PEN',
      },
    });
  });

  it('should transport exact decimal strings ("10.00", "150.25") without number or binary conversion (A7)', () => {
    for (const amount of ['10.00', '150.25']) {
      const payload: CashPaymentCreateRequest = {
        sale_id: '018f01b5-d2f5-780a-80ba-45bb21b758d8',
        method: 'CASH',
        amount,
        currency: 'PEN',
      };

      service.recordCashPayment(payload, 'key-test').subscribe();

      const req = httpMock.expectOne('/api/v1/payments');
      expect(typeof req.request.body.amount).toBe('string');
      expect(req.request.body.amount).toBe(amount);
      expect(Number.isFinite(req.request.body.amount)).toBe(false);

      req.flush({
        id: 'pay-1',
        business_id: 'biz-1',
        shift_id: 'shift-1',
        created_by_user_id: 'user-1',
        method: 'CASH',
        amount,
        currency: 'PEN',
        verification_status: 'RECORDED',
        occurred_at: '2026-09-09T10:05:00Z',
        created_at: '2026-09-09T10:05:00Z',
        allocation: {
          payment_id: 'pay-1',
          sale_id: payload.sale_id,
          allocated_amount: amount,
          currency: 'PEN',
        },
      });
    }
  });

  it('should call GET /api/v1/payments/{payment_id}/evidence on listEvidence', () => {
    const paymentId = 'pay-uuid-abc';
    const mockEvidenceList = [
      {
        id: 'evi-1',
        business_id: 'biz-1',
        payment_id: paymentId,
        storage_key: 'path/to/file.jpg',
        sha256: 'a'.repeat(64),
        mime_type: 'image/jpeg',
        size_bytes: 5000,
        evidence_type: 'PAYMENT_RECEIPT' as const,
        capture_source: 'CAMERA' as const,
        status: 'UPLOADED' as const,
        captured_at: '2026-09-09T10:00:00Z',
        created_at: '2026-09-09T10:01:00Z',
      },
    ];

    service.listEvidence(paymentId).subscribe((res) => {
      expect(res.length).toBe(1);
      expect(res[0].id).toBe('evi-1');
      expect(res[0].status).toBe('UPLOADED');
    });

    const req = httpMock.expectOne(`/api/v1/payments/${paymentId}/evidence`);
    expect(req.request.method).toBe('GET');
    req.flush(mockEvidenceList);
  });

  it('should call GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/extraction on getEvidenceExtraction', () => {
    const paymentId = 'pay-uuid-abc';
    const evidenceId = 'evi-uuid-123';
    const mockExtraction = {
      evidence_id: evidenceId,
      status: 'EXTRACTED' as const,
      engine: 'tesseract',
      engine_version: '5.3.0',
      fields: {
        payment_method: { value: 'YAPE', confidence: 95 },
        amount: { value: '50.00', confidence: 92 },
        currency: { value: 'PEN', confidence: 92 },
        operation_code: { value: '12345678', confidence: 90 },
        recipient: { value: 'Tienda ABC', confidence: 85 },
        occurred_at: { value: '2026-09-09T10:00:00Z', confidence: 88 },
      },
      overall_confidence: 90,
      error_code: null,
      created_at: '2026-09-09T10:01:00Z',
      completed_at: '2026-09-09T10:01:02Z',
    };

    service.getEvidenceExtraction(paymentId, evidenceId).subscribe((res) => {
      expect(res.evidence_id).toBe(evidenceId);
      expect(res.status).toBe('EXTRACTED');
      expect(res.overall_confidence).toBe(90);
      expect(res.fields.amount?.value).toBe('50.00');
    });

    const req = httpMock.expectOne(
      `/api/v1/payments/${paymentId}/evidence/${evidenceId}/extraction`
    );
    expect(req.request.method).toBe('GET');
    req.flush(mockExtraction);
  });

  it('should call POST /api/v1/payments/{payment_id}/evidence/{evidence_id}/view-intent on createEvidenceViewIntent', () => {
    const paymentId = 'pay-uuid-abc';
    const evidenceId = 'evi-uuid-123';
    const mockViewIntent = {
      read_url: 'http://localhost:9000/payment-evidence/receipt.jpg?token=xyz',
      expires_at: '2026-09-10T16:05:00Z',
    };

    service.createEvidenceViewIntent(paymentId, evidenceId).subscribe((res) => {
      expect(res.read_url).toBe(mockViewIntent.read_url);
      expect(res.expires_at).toBe(mockViewIntent.expires_at);
    });

    const req = httpMock.expectOne(
      `/api/v1/payments/${paymentId}/evidence/${evidenceId}/view-intent`
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush(mockViewIntent, { status: 201, statusText: 'Created' });
  });

  it('should call GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/reviews on listEvidenceReviews', () => {
    const paymentId = 'pay-uuid-abc';
    const evidenceId = 'evi-uuid-123';
    const mockReviews = [
      {
        review_id: 'rev-1',
        evidence_id: evidenceId,
        extraction_id: 'ext-1',
        revision: 1,
        corrections: { amount: '60.00' },
        effective_fields: {
          payment_method: { value: 'YAPE', source: 'OCR' as const, ocr_confidence: 95 },
          amount: { value: '60.00', source: 'HUMAN_REVIEW' as const, ocr_confidence: 80 },
          currency: { value: 'PEN', source: 'OCR' as const, ocr_confidence: 92 },
          operation_code: { value: '123456', source: 'OCR' as const, ocr_confidence: 90 },
          recipient: { value: null, source: 'OCR' as const, ocr_confidence: null },
          occurred_at: { value: null, source: 'OCR' as const, ocr_confidence: null },
        },
        reason: 'Corrección de monto verificado en imagen',
        reviewed_by_user_id: 'user-1',
        created_at: '2026-09-10T16:00:00Z',
      },
    ];

    service.listEvidenceReviews(paymentId, evidenceId).subscribe((res) => {
      expect(res.length).toBe(1);
      expect(res[0].revision).toBe(1);
      expect(res[0].effective_fields.amount.source).toBe('HUMAN_REVIEW');
    });

    const req = httpMock.expectOne(
      `/api/v1/payments/${paymentId}/evidence/${evidenceId}/reviews`
    );
    expect(req.request.method).toBe('GET');
    req.flush(mockReviews);
  });

  it('should call POST /api/v1/payments/{payment_id}/evidence/{evidence_id}/reviews with Idempotency-Key on submitEvidenceReview', () => {
    const paymentId = 'pay-uuid-abc';
    const evidenceId = 'evi-uuid-123';
    const payload = {
      corrections: {
        amount: '60.00',
        recipient: null,
      },
      reason: 'Monto corregido y destinatario removido por falta de legibilidad',
    };
    const idempotencyKey = 'key-review-001';

    const mockResponse = {
      review_id: 'rev-new',
      evidence_id: evidenceId,
      extraction_id: 'ext-1',
      revision: 1,
      corrections: payload.corrections,
      effective_fields: {
        payment_method: { value: 'YAPE', source: 'OCR' as const, ocr_confidence: 95 },
        amount: { value: '60.00', source: 'HUMAN_REVIEW' as const, ocr_confidence: 80 },
        currency: { value: 'PEN', source: 'OCR' as const, ocr_confidence: 92 },
        operation_code: { value: '123456', source: 'OCR' as const, ocr_confidence: 90 },
        recipient: { value: null, source: 'HUMAN_REVIEW' as const, ocr_confidence: 85 },
        occurred_at: { value: null, source: 'OCR' as const, ocr_confidence: null },
      },
      reason: payload.reason,
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:01:00Z',
    };

    service.submitEvidenceReview(paymentId, evidenceId, payload, idempotencyKey).subscribe((res) => {
      expect(res.review_id).toBe('rev-new');
      expect(res.effective_fields.amount.value).toBe('60.00');
      expect(res.effective_fields.recipient.value).toBeNull();
    });

    const req = httpMock.expectOne(
      `/api/v1/payments/${paymentId}/evidence/${evidenceId}/reviews`
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    expect(req.request.body).toEqual(payload);
    req.flush(mockResponse, { status: 201, statusText: 'Created' });
  });
});
