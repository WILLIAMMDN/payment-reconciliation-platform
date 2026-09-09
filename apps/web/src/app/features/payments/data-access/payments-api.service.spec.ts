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
      expect(res.allocation.allocated_amount).toBe('150.50');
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
});
