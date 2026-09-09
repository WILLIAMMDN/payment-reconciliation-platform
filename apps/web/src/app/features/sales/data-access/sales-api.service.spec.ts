import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { SalesApiService } from './sales-api.service';
import { SaleCreateRequest, SaleRead } from './sales-http.models';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('SalesApiService', () => {
  let service: SalesApiService;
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
        SalesApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(SalesApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should post SaleCreateRequest with exact decimal string and Idempotency-Key header', () => {
    const payload: SaleCreateRequest = {
      branch_id: '00000000-0000-0000-0000-000000000010',
      register_id: '00000000-0000-0000-0000-000000000020',
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      sale_number: 'VTA-001',
      total_amount: '150.50',
      currency: 'PEN',
    };

    const idempotencyKey = 'key-uuid-12345';

    const mockResponse: SaleRead = {
      id: 'sale-uuid-999',
      business_id: '00000000-0000-0000-0000-000000000001',
      branch_id: payload.branch_id,
      register_id: payload.register_id,
      shift_id: payload.shift_id,
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      sale_number: 'VTA-001',
      total_amount: '150.50',
      currency: 'PEN',
      status: 'RECORDED',
      occurred_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:00:00Z',
    };

    service.createSale(payload, idempotencyKey).subscribe((res) => {
      expect(res.id).toBe('sale-uuid-999');
      expect(res.status).toBe('RECORDED');
      expect(res.total_amount).toBe('150.50');
    });

    const req = httpMock.expectOne('/api/v1/sales');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    expect(typeof req.request.body.total_amount).toBe('string');
    expect(req.request.body.total_amount).toBe('150.50');
    expect(req.request.body).toEqual(payload);

    req.flush(mockResponse, { status: 201, statusText: 'Created' });
  });

  it('should reuse the exact same Idempotency-Key on retry', () => {
    const payload: SaleCreateRequest = {
      branch_id: '00000000-0000-0000-0000-000000000010',
      register_id: '00000000-0000-0000-0000-000000000020',
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      sale_number: 'VTA-001',
      total_amount: '150.50',
      currency: 'PEN',
    };

    const idempotencyKey = 'key-uuid-retry-stable';

    // First attempt fails with 504 Gateway Timeout
    service.createSale(payload, idempotencyKey).subscribe({
      error: (err) => expect(err.status).toBe(504),
    });

    const req1 = httpMock.expectOne('/api/v1/sales');
    expect(req1.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    req1.flush('Timeout', { status: 504, statusText: 'Gateway Timeout' });

    // Second attempt (retry) MUST send the same key
    service.createSale(payload, idempotencyKey).subscribe((res) => {
      expect(res.status).toBe('RECORDED');
    });

    const req2 = httpMock.expectOne('/api/v1/sales');
    expect(req2.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    req2.flush({
      id: 'sale-uuid-999',
      business_id: '00000000-0000-0000-0000-000000000001',
      branch_id: payload.branch_id,
      register_id: payload.register_id,
      shift_id: payload.shift_id,
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      sale_number: 'VTA-001',
      total_amount: '150.50',
      currency: 'PEN',
      status: 'RECORDED',
      occurred_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:00:00Z',
    });
  });

  it('should get Sale by ID', () => {
    const saleId = '018f01b5-d2f5-780a-80ba-45bb21b758d8';
    service.getSale(saleId).subscribe((res) => {
      expect(res.id).toBe(saleId);
    });

    const req = httpMock.expectOne(`/api/v1/sales/${saleId}`);
    expect(req.request.method).toBe('GET');
    req.flush({
      id: saleId,
      business_id: '00000000-0000-0000-0000-000000000001',
      branch_id: '00000000-0000-0000-0000-000000000010',
      register_id: '00000000-0000-0000-0000-000000000020',
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      sale_number: 'VTA-001',
      total_amount: '150.50',
      currency: 'PEN',
      status: 'RECORDED',
      occurred_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:00:00Z',
    });
  });

  it('should transport exact decimal strings ("10.00", "150.25") without number or binary conversion (A7)', () => {
    for (const amount of ['10.00', '150.25']) {
      const payload: SaleCreateRequest = {
        branch_id: '00000000-0000-0000-0000-000000000010',
        register_id: '00000000-0000-0000-0000-000000000020',
        shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
        sale_number: `VTA-${amount}`,
        total_amount: amount,
        currency: 'PEN',
      };

      service.createSale(payload, 'key-test').subscribe();

      const req = httpMock.expectOne('/api/v1/sales');
      expect(typeof req.request.body.total_amount).toBe('string');
      expect(req.request.body.total_amount).toBe(amount);
      expect(Number.isFinite(req.request.body.total_amount)).toBe(false);

      req.flush({
        id: 'sale-1',
        business_id: 'biz-1',
        branch_id: payload.branch_id,
        register_id: payload.register_id,
        shift_id: payload.shift_id,
        created_by_user_id: 'user-1',
        sale_number: payload.sale_number,
        total_amount: amount,
        currency: 'PEN',
        status: 'RECORDED',
        occurred_at: '2026-09-09T10:00:00Z',
        created_at: '2026-09-09T10:00:00Z',
      });
    }
  });
});
