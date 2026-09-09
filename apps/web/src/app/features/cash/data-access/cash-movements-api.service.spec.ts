import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { CashMovementsApiService } from './cash-movements-api.service';
import {
  CashMovementCreateRequest,
  CashMovementRead,
  CashMovementReversalRequest,
} from './cash-movements-http.models';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('CashMovementsApiService', () => {
  let service: CashMovementsApiService;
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
        CashMovementsApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(CashMovementsApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should post cash movement with exact decimal string and Idempotency-Key header', () => {
    const payload: CashMovementCreateRequest = {
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      type: 'PAYOUT',
      amount: '50.00',
      currency: 'PEN',
      reason: 'Compra de artículos de limpieza urgente',
    };

    const idempotencyKey = 'key-mov-123';

    const mockResponse: CashMovementRead = {
      id: 'mov-uuid-1',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: payload.shift_id,
      type: 'PAYOUT',
      amount: '50.00',
      currency: 'PEN',
      reason: payload.reason,
      reverses_cash_movement_id: null,
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      occurred_at: '2026-09-09T10:10:00Z',
      created_at: '2026-09-09T10:10:00Z',
    };

    service.createCashMovement(payload, idempotencyKey).subscribe((res) => {
      expect(res.id).toBe('mov-uuid-1');
      expect(res.type).toBe('PAYOUT');
      expect(res.amount).toBe('50.00');
    });

    const req = httpMock.expectOne('/api/v1/cash-movements');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    expect(typeof req.request.body.amount).toBe('string');
    expect(req.request.body.amount).toBe('50.00');
    expect(req.request.body.reason).toBe('Compra de artículos de limpieza urgente');

    req.flush(mockResponse, { status: 201, statusText: 'Created' });
  });

  it('should post reversal targeting specific movement with reason and Idempotency-Key', () => {
    const movementId = 'mov-target-uuid-1';
    const payload: CashMovementReversalRequest = {
      reason: 'Error de digitación en egreso',
    };

    const idempotencyKey = 'key-rev-123';

    const mockResponse: CashMovementRead = {
      id: 'rev-uuid-2',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      type: 'REVERSAL',
      amount: '50.00',
      currency: 'PEN',
      reason: payload.reason,
      reverses_cash_movement_id: movementId,
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      occurred_at: '2026-09-09T10:15:00Z',
      created_at: '2026-09-09T10:15:00Z',
    };

    service.reverseCashMovement(movementId, payload, idempotencyKey).subscribe((res) => {
      expect(res.id).toBe('rev-uuid-2');
      expect(res.type).toBe('REVERSAL');
      expect(res.reverses_cash_movement_id).toBe(movementId);
    });

    const req = httpMock.expectOne(`/api/v1/cash-movements/${movementId}/reverse`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    expect(req.request.body).toEqual(payload);

    req.flush(mockResponse, { status: 201, statusText: 'Created' });
  });

  it('should reuse the exact same Idempotency-Key on retry', () => {
    const payload: CashMovementCreateRequest = {
      shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      type: 'CASH_DROP',
      amount: '200.00',
      currency: 'PEN',
      reason: 'Remesa a bóveda de seguridad',
    };

    const idempotencyKey = 'key-mov-retry-stable';

    service.createCashMovement(payload, idempotencyKey).subscribe({
      error: (err) => expect(err.status).toBe(504),
    });

    const req1 = httpMock.expectOne('/api/v1/cash-movements');
    expect(req1.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    req1.flush('Timeout', { status: 504, statusText: 'Gateway Timeout' });

    service.createCashMovement(payload, idempotencyKey).subscribe((res) => {
      expect(res.type).toBe('CASH_DROP');
    });

    const req2 = httpMock.expectOne('/api/v1/cash-movements');
    expect(req2.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    req2.flush({
      id: 'mov-drop-uuid',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: payload.shift_id,
      type: 'CASH_DROP',
      amount: '200.00',
      currency: 'PEN',
      reason: payload.reason,
      reverses_cash_movement_id: null,
      created_by_user_id: '00000000-0000-0000-0000-000000000002',
      occurred_at: '2026-09-09T10:10:00Z',
      created_at: '2026-09-09T10:10:00Z',
    });
  });

  it('should transport exact decimal strings ("10.00", "150.25") without number or binary conversion (A7)', () => {
    for (const amount of ['10.00', '150.25']) {
      const payload: CashMovementCreateRequest = {
        shift_id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
        type: 'PAYOUT',
        amount,
        currency: 'PEN',
        reason: 'Test payout',
      };

      service.createCashMovement(payload, 'key-test').subscribe();

      const req = httpMock.expectOne('/api/v1/cash-movements');
      expect(typeof req.request.body.amount).toBe('string');
      expect(req.request.body.amount).toBe(amount);
      expect(Number.isFinite(req.request.body.amount)).toBe(false);

      req.flush({
        id: 'mov-1',
        business_id: 'biz-1',
        shift_id: payload.shift_id,
        type: 'PAYOUT',
        amount,
        currency: 'PEN',
        reason: payload.reason,
        reverses_cash_movement_id: null,
        created_by_user_id: 'user-1',
        occurred_at: '2026-09-09T10:10:00Z',
        created_at: '2026-09-09T10:10:00Z',
      });
    }
  });
});
