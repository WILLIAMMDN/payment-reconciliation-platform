import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { CashCloseApiService } from './cash-close-api.service';
import {
  CashCloseRead,
  CashCloseRequest,
  CashPositionRead,
} from './cash-close-http.models';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('CashCloseApiService', () => {
  let service: CashCloseApiService;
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
        CashCloseApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(CashCloseApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should get cash position and preserve exact decimal strings and reversal breakdown', () => {
    const shiftId = '018f01b5-a2db-7cb6-9d62-a6bed3b2d425';
    const mockPosition: CashPositionRead = {
      shift_id: shiftId,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      cash_in: '0.00',
      payout: '20.00',
      cash_drop: '0.00',
      reversals: {
        cash_in: '0.00',
        payout: '0.00',
        cash_drop: '0.00',
      },
      expected_cash: '130.00',
      calculated_at: '2026-09-09T12:00:00Z',
    };

    service.getCashPosition(shiftId).subscribe((res) => {
      expect(res.shift_id).toBe(shiftId);
      expect(res.currency).toBe('PEN');
      expect(res.opening_cash).toBe('100.00');
      expect(typeof res.opening_cash).toBe('string');
      expect(res.cash_payments).toBe('50.00');
      expect(typeof res.cash_payments).toBe('string');
      expect(res.payout).toBe('20.00');
      expect(typeof res.payout).toBe('string');
      expect(res.reversals.payout).toBe('0.00');
      expect(res.expected_cash).toBe('130.00');
      expect(typeof res.expected_cash).toBe('string');
      expect(res.calculated_at).toBe('2026-09-09T12:00:00Z');
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/cash-position`);
    expect(req.request.method).toBe('GET');
    req.flush(mockPosition);
  });

  it('should post shift close with observed_cash, currency, and Idempotency-Key header', () => {
    const shiftId = '018f01b5-a2db-7cb6-9d62-a6bed3b2d425';
    const payload: CashCloseRequest = {
      observed_cash: '130.00',
      currency: 'PEN',
    };
    const idempotencyKey = 'key-close-test-001';

    const mockClose: CashCloseRead = {
      id: '018f01b5-close-0001',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: shiftId,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '130.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: '00000000-0000-0000-0000-000000000002',
      closed_at: '2026-09-09T12:05:00Z',
    };

    service.closeShift(shiftId, payload, idempotencyKey).subscribe((res) => {
      expect(res.id).toBe('018f01b5-close-0001');
      expect(res.status).toBe('BALANCED');
      expect(res.difference_amount).toBe('0.00');
      expect(res.expected_cash).toBe('130.00');
      expect(res.observed_cash).toBe('130.00');
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/close`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    expect(req.request.body).toEqual({
      observed_cash: '130.00',
      currency: 'PEN',
    });

    req.flush(mockClose, { status: 201, statusText: 'Created' });
  });

  it('should get official persisted cash close snapshot without recalculation', () => {
    const shiftId = '018f01b5-a2db-7cb6-9d62-a6bed3b2d425';
    const mockClose: CashCloseRead = {
      id: '018f01b5-close-0002',
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: shiftId,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '125.00',
      difference_amount: '-5.00',
      status: 'DIFFERENCE',
      closed_by_user_id: '00000000-0000-0000-0000-000000000002',
      closed_at: '2026-09-09T12:05:00Z',
    };

    service.getCashClose(shiftId).subscribe((res) => {
      expect(res.id).toBe('018f01b5-close-0002');
      expect(res.status).toBe('DIFFERENCE');
      expect(res.difference_amount).toBe('-5.00');
      expect(res.expected_cash).toBe('130.00');
      expect(res.observed_cash).toBe('125.00');
    });

    const req = httpMock.expectOne(`/api/v1/shifts/${shiftId}/cash-close`);
    expect(req.request.method).toBe('GET');
    req.flush(mockClose);
  });
});
