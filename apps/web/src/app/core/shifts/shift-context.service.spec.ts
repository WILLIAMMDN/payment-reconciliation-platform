import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { ShiftContextService } from './shift-context.service';
import { ShiftsApiService } from './shifts-api.service';
import { ShiftRead } from './shifts-http.models';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';

describe('ShiftContextService & ShiftsApiService', () => {
  let service: ShiftContextService;
  let httpMock: HttpTestingController;

  const testRegisterId = '00000000-0000-0000-0000-000000000099';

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
        ShiftsApiService,
        ShiftContextService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(ShiftContextService);
    httpMock = TestBed.inject(HttpTestingController);

    service.activeRegister.set({
      id: testRegisterId,
      business_id: '00000000-0000-0000-0000-000000000001',
      branch_id: '00000000-0000-0000-0000-000000000088',
      code: 'REG-01',
      name: 'Caja Principal',
      status: 'ACTIVE',
      created_at: '2026-09-09T10:00:00Z',
      updated_at: '2026-09-09T10:00:00Z',
    });
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should load current shift successfully when OPEN', () => {
    const mockShift: ShiftRead = {
      id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      business_id: '00000000-0000-0000-0000-000000000001',
      register_id: testRegisterId,
      opened_by_user_id: '00000000-0000-0000-0000-000000000002',
      closed_by_user_id: null,
      opened_at: '2026-09-09T10:00:00Z',
      closed_at: null,
      opening_cash: '100.00',
      currency: 'PEN',
      status: 'OPEN',
      created_at: '2026-09-09T10:00:00Z',
      updated_at: '2026-09-09T10:00:00Z',
    };

    service.loadCurrentShift().subscribe((shift) => {
      expect(shift).toEqual(mockShift);
      expect(service.isShiftOpen()).toBe(true);
      expect(service.currentShift()?.id).toBe('018f01b5-a2db-7cb6-9d62-a6bed3b2d425');
    });

    const req = httpMock.expectOne(`/api/v1/shifts/current?register_id=${testRegisterId}`);
    expect(req.request.method).toBe('GET');
    req.flush(mockShift);
  });

  it('should set currentShift to null when 404 active_shift_not_found', () => {
    service.loadCurrentShift().subscribe((shift) => {
      expect(shift).toBeNull();
      expect(service.isShiftOpen()).toBe(false);
      expect(service.currentShift()).toBeNull();
    });

    const req = httpMock.expectOne(`/api/v1/shifts/current?register_id=${testRegisterId}`);
    req.flush(
      { application_code: 'active_shift_not_found', detail: 'No active shift found.' },
      { status: 404, statusText: 'Not Found' }
    );
  });

  it('should open shift with opening cash', () => {
    const mockShift: ShiftRead = {
      id: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      business_id: '00000000-0000-0000-0000-000000000001',
      register_id: testRegisterId,
      opened_by_user_id: '00000000-0000-0000-0000-000000000002',
      closed_by_user_id: null,
      opened_at: '2026-09-09T10:00:00Z',
      closed_at: null,
      opening_cash: '150.00',
      currency: 'PEN',
      status: 'OPEN',
      created_at: '2026-09-09T10:00:00Z',
      updated_at: '2026-09-09T10:00:00Z',
    };

    service.openShift('150.00').subscribe((shift) => {
      expect(shift).toEqual(mockShift);
      expect(service.isShiftOpen()).toBe(true);
    });

    const req = httpMock.expectOne('/api/v1/shifts/open');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      register_id: testRegisterId,
      opening_cash: '150.00',
    });
    req.flush(mockShift, { status: 201, statusText: 'Created' });
  });

  it('initShiftForBusiness(false) for WORKER issues 0 POST calls and sets noRegisterAssigned when no registers exist', () => {
    service.activeRegister.set(null);
    service.activeBranch.set(null);

    service.initShiftForBusiness(false).subscribe((shift) => {
      expect(shift).toBeNull();
      expect(service.noRegisterAssigned()).toBe(true);
      expect(service.error()).toContain('No hay cajas configuradas en este negocio');
    });

    // Expect GET /branches
    const branchReq = httpMock.expectOne('/api/v1/branches');
    expect(branchReq.request.method).toBe('GET');
    branchReq.flush([]);

    // Verify no further requests (0 POST /branches, 0 POST /registers)
  });
});
