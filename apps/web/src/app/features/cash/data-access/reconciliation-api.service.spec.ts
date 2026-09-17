import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { ReconciliationApiService } from './reconciliation-api.service';
import {
  AnomalyResolutionResponse,
  ReconciliationRunRead,
  ShiftAnomaliesRead,
} from './reconciliation-http.models';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('ReconciliationApiService', () => {
  let service: ReconciliationApiService;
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

  const shiftId = 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22';

  const mockRunResponse: ReconciliationRunRead = {
    id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    business_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    shift_id: shiftId,
    status: 'COMPLETED',
    started_at: '2026-09-10T20:00:00Z',
    completed_at: '2026-09-10T20:00:01Z',
    created_by_user_id: 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
    created_at: '2026-09-10T20:00:01Z',
    summary: {
      total_open_anomalies: 2,
      counts_by_type: {
        SALE_WITHOUT_PAYMENT: 1,
        PAYMENT_AMOUNT_MISMATCH: 1,
        PAYMENT_WITHOUT_SALE: 0,
        POSSIBLE_DUPLICATE_PAYMENT: 0,
        CONFIRMED_DUPLICATE_PAYMENT: 0,
        DECLARED_METHOD_MISMATCH: 0,
      },
      cash_close_difference: '-10.0000',
    },
  };

  const mockAnomaliesResponse: ShiftAnomaliesRead = {
    reconciliation_run_id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    shift_id: shiftId,
    summary: mockRunResponse.summary,
    anomalies: [
      {
        id: 'e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a44',
        type: 'SALE_WITHOUT_PAYMENT',
        status: 'OPEN',
        sale_id: 'f5eebc99-9c0b-4ef8-bb6d-6bb9bd380a55',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '100.0000',
        observed_amount: '0.0000',
        currency: 'PEN',
        details: {
          reason_code: 'NO_PAYMENT_ALLOCATION',
        },
        created_at: '2026-09-10T20:00:01Z',
      },
      {
        id: 'e6eebc99-9c0b-4ef8-bb6d-6bb9bd380a66',
        type: 'PAYMENT_AMOUNT_MISMATCH',
        status: 'OPEN',
        sale_id: null,
        payment_id: 'd3eebc99-9c0b-4ef8-bb6d-6bb9bd380a77',
        related_payment_id: null,
        expected_amount: '50.0000',
        observed_amount: '40.0000',
        currency: 'PEN',
        details: {
          source: 'HUMAN_REVIEW',
          evidence_id: 'a1eebc99-9c0b-4ef8-bb6d-6bb9bd380a88',
        },
        created_at: '2026-09-10T20:00:01Z',
      },
    ],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ReconciliationApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(ReconciliationApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should post runReconciliation with Idempotency-Key header', () => {
    const key = 'idem-test-key-123';
    let result: ReconciliationRunRead | undefined;

    service.runReconciliation(shiftId, key).subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/reconciliation`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(key);
    expect(req.request.body).toEqual({});

    req.flush(mockRunResponse);

    expect(result).toEqual(mockRunResponse);
    expect(result?.summary.total_open_anomalies).toBe(2);
    expect(result?.summary.cash_close_difference).toBe('-10.0000');
  });

  it('should getLatestReconciliation from correct endpoint', () => {
    let result: ReconciliationRunRead | undefined;

    service.getLatestReconciliation(shiftId).subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/reconciliation/latest`);
    expect(req.request.method).toBe('GET');

    req.flush(mockRunResponse);

    expect(result).toEqual(mockRunResponse);
  });

  it('should propagate 404 reconciliation_not_found error', () => {
    let errorResponse: { status: number; error: { detail: string } } | undefined;

    service.getLatestReconciliation(shiftId).subscribe({
      next: () => {
        throw new Error('Should not succeed');
      },
      error: (err) => {
        errorResponse = err;
      },
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/reconciliation/latest`);
    req.flush(
      { detail: 'reconciliation_not_found' },
      { status: 404, statusText: 'Not Found' }
    );

    expect(errorResponse!.status).toBe(404);
    expect(errorResponse!.error.detail).toBe('reconciliation_not_found');
  });

  it('should getShiftAnomalies from /shifts/{shift_id}/anomalies', () => {
    let result: ShiftAnomaliesRead | undefined;

    service.getShiftAnomalies(shiftId).subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/anomalies`);
    expect(req.request.method).toBe('GET');

    req.flush(mockAnomaliesResponse);

    expect(result).toEqual(mockAnomaliesResponse);
    expect(result?.anomalies.length).toBe(2);
  });

  it('should resolveAnomaly via POST /shifts/{shift_id}/anomalies/{anomaly_id}/resolve with Idempotency-Key', () => {
    const anomalyId = 'e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a44';
    const key = 'idem-resolve-123';
    const payload = { reason: 'Resolución justificada por supervisor' };

    const mockResponse: AnomalyResolutionResponse = {
      id: 'res-111',
      business_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      shift_id: shiftId,
      reconciliation_run_id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      anomaly_id: anomalyId,
      resolved_by_user_id: 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
      reason: 'Resolución justificada por supervisor',
      resolved_at: '2026-09-16T22:30:00Z',
      created_at: '2026-09-16T22:30:00Z',
    };

    let result: unknown;
    service.resolveAnomaly(shiftId, anomalyId, payload, key).subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/anomalies/${anomalyId}/resolve`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(key);
    expect(req.request.body).toEqual(payload);

    req.flush(mockResponse);

    expect(result).toEqual(mockResponse);
  });
});
