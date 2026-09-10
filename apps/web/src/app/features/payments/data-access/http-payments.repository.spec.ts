import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { HttpPaymentsRepository } from './http-payments.repository';
import { PaymentsApiService } from './payments-api.service';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { CashPaymentRead } from './payments-http.models';

describe('HttpPaymentsRepository', () => {
  let repository: HttpPaymentsRepository;
  let paymentsApiMock: {
    recordPayment: ReturnType<typeof vi.fn>;
    requestUploadIntent: ReturnType<typeof vi.fn>;
    uploadToPresignedUrl: ReturnType<typeof vi.fn>;
    finalizeEvidence: ReturnType<typeof vi.fn>;
  };
  let cashRepoMock: {
    refreshCashPosition: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    paymentsApiMock = {
      recordPayment: vi.fn(),
      requestUploadIntent: vi.fn(),
      uploadToPresignedUrl: vi.fn(),
      finalizeEvidence: vi.fn(),
    };

    cashRepoMock = {
      refreshCashPosition: vi.fn().mockResolvedValue(null),
    };

    TestBed.configureTestingModule({
      providers: [
        HttpPaymentsRepository,
        { provide: PaymentsApiService, useValue: paymentsApiMock },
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
});
