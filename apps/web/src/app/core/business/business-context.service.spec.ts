import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';

import { BusinessContextService } from './business-context.service';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import {
  CurrentBusinessResponse,
  UserBusiness,
} from './current-business.model';
import { InMemorySessionStore } from '../session/in-memory-session.store';
import { ShiftContextService } from '../shifts/shift-context.service';
import { ConnectivityService } from '../connectivity/connectivity.service';

describe('BusinessContextService', () => {
  let service: BusinessContextService;
  let httpMock: HttpTestingController;
  let sessionStore: InMemorySessionStore;
  let shiftContext: ShiftContextService;
  let connectivity: ConnectivityService;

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

  const sampleOwnerResponse: CurrentBusinessResponse = {
    id: 'biz-1',
    name: 'Bodega San José',
    currency: 'PEN',
    timezone: 'America/Lima',
    operating_mode: 'SOLO',
    role: 'OWNER',
    permissions: [
      'create_branch',
      'view_branch',
      'create_register',
      'view_register',
      'open_shift',
      'view_shift',
      'create_sale',
      'create_cash_payment',
      'create_digital_payment',
      'create_payment_evidence',
      'review_payment_evidence',
      'create_cash_movement',
      'reverse_cash_movement',
      'declare_observed_cash',
      'close_shift',
      'view_financial_audit',
    ],
    created_at: '2026-09-04T01:04:07Z',
    updated_at: '2026-09-04T01:04:07Z',
  };

  const sampleWorkerResponse: CurrentBusinessResponse = {
    id: 'biz-2',
    name: 'Farmacia Santa María',
    currency: 'PEN',
    timezone: 'America/Lima',
    operating_mode: 'TEAM',
    role: 'WORKER',
    permissions: [
      'view_branch',
      'view_register',
      'open_shift',
      'view_shift',
      'create_sale',
      'create_cash_payment',
      'create_digital_payment',
      'create_payment_evidence',
      'review_payment_evidence',
      'create_cash_movement',
      'declare_observed_cash',
      'close_shift',
    ],
    created_at: '2026-09-04T01:04:07Z',
    updated_at: '2026-09-04T01:04:07Z',
  };

  beforeEach(() => {
    sessionStorage.clear();

    const mockShift = {
      reset: vi.fn(),
      loadCurrentShift: vi.fn().mockReturnValue(of(null)),
    };
    const mockStore = {
      clearTenantData: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        BusinessContextService,
        { provide: InMemorySessionStore, useValue: mockStore },
        { provide: ShiftContextService, useValue: mockShift },
        ConnectivityService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(BusinessContextService);
    httpMock = TestBed.inject(HttpTestingController);
    sessionStore = TestBed.inject(InMemorySessionStore);
    shiftContext = TestBed.inject(ShiftContextService);
    connectivity = TestBed.inject(ConnectivityService);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });


  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('Bootstrap Flow', () => {
    it('should transition to onboarding when user has 0 businesses', () => {
      service.bootstrap().subscribe();

      const req = httpMock.expectOne('/api/v1/businesses');
      expect(req.request.method).toBe('GET');
      req.flush([]);

      expect(service.bootstrapStatus()).toBe('onboarding');
      expect(service.availableBusinesses()).toEqual([]);
      expect(service.activeBusiness()).toBeNull();
    });

    it('should auto-select and load current business when user has exactly 1 business', () => {
      const singleBiz: UserBusiness = {
        id: 'biz-1',
        name: 'Bodega San José',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
      };

      service.bootstrap().subscribe();

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush([singleBiz]);

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-1');
      reqCurrent.flush(sampleOwnerResponse);

      expect(service.bootstrapStatus()).toBe('ready');
      expect(service.activeBusinessId()).toBe('biz-1');
      expect(service.businessDisplayName()).toBe('Bodega San José');
      expect(service.role()).toBe('OWNER');
      expect(service.operatingMode()).toBe('SOLO');
      expect(service.isSoloMode()).toBe(true);
      expect(service.isTeamMode()).toBe(false);
    });

    it('should transition to selection when user has multiple businesses and no session stored', () => {
      const multiple: UserBusiness[] = [
        {
          id: 'biz-1',
          name: 'Bodega San José',
          currency: 'PEN',
          timezone: 'America/Lima',
          operating_mode: 'SOLO',
          role: 'OWNER',
        },
        {
          id: 'biz-2',
          name: 'Farmacia Santa María',
          currency: 'PEN',
          timezone: 'America/Lima',
          operating_mode: 'TEAM',
          role: 'WORKER',
        },
      ];

      service.bootstrap().subscribe();

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush(multiple);

      expect(service.bootstrapStatus()).toBe('selection');
      expect(service.availableBusinesses().length).toBe(2);
      expect(service.activeBusiness()).toBeNull();
    });

    it('should auto-select last session business when stored ID is valid in user businesses', () => {
      sessionStorage.setItem('recon_active_business_id', 'biz-2');

      const multiple: UserBusiness[] = [
        {
          id: 'biz-1',
          name: 'Bodega San José',
          currency: 'PEN',
          timezone: 'America/Lima',
          operating_mode: 'SOLO',
          role: 'OWNER',
        },
        {
          id: 'biz-2',
          name: 'Farmacia Santa María',
          currency: 'PEN',
          timezone: 'America/Lima',
          operating_mode: 'TEAM',
          role: 'WORKER',
        },
      ];

      service.bootstrap().subscribe();

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush(multiple);

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-2');
      reqCurrent.flush(sampleWorkerResponse);

      expect(service.bootstrapStatus()).toBe('ready');
      expect(service.activeBusinessId()).toBe('biz-2');
      expect(service.role()).toBe('WORKER');
      expect(service.isTeamMode()).toBe(true);
    });

    it('should transition to error state and NOT assume 0 businesses when GET /businesses fails', () => {
      service.bootstrap().subscribe();

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush(
        { detail: 'Internal server error' },
        { status: 500, statusText: 'Server Error' }
      );

      expect(service.bootstrapStatus()).toBe('error');
      expect(service.errorMessage()).toBeTruthy();
      expect(service.availableBusinesses()).toEqual([]);
    });
  });

  describe('Business Switching & Isolation', () => {
    it('should clear tenant-scoped state in session store and shift context when switching', () => {
      const clearTenantSpy = vi.spyOn(sessionStore, 'clearTenantData');
      const resetShiftSpy = vi.spyOn(shiftContext, 'reset');

      service.selectBusiness('biz-2').subscribe();

      expect(clearTenantSpy).toHaveBeenCalled();
      expect(resetShiftSpy).toHaveBeenCalled();

      const req = httpMock.expectOne('/api/v1/businesses/current');
      expect(req.request.headers.get('X-Business-Id')).toBe('biz-2');
      req.flush(sampleWorkerResponse);

      expect(service.bootstrapStatus()).toBe('ready');
      expect(service.activeBusinessId()).toBe('biz-2');
      expect(service.role()).toBe('WORKER');
    });

    it('should block business switching when offline without authoritative context', () => {
      connectivity.setMockOnline(false);

      const caught = { err: null as Error | null };
      service.selectBusiness('biz-2').subscribe({
        error: (err: unknown) => {
          caught.err = err instanceof Error ? err : new Error(String(err));
        },
      });

      expect(caught.err).toBeTruthy();
      expect(caught.err?.message).toContain('Sin conexión');
      httpMock.expectNone('/api/v1/businesses/current');



    });

    it('should invalidate active context and return to selection when GET /businesses/current returns 403', () => {
      service.selectBusiness('biz-unauthorized').subscribe({
        error: () => {},
      });

      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(
        { application_code: 'business_access_denied', detail: 'Access denied' },
        { status: 403, statusText: 'Forbidden' }
      );

      expect(service.bootstrapStatus()).toBe('selection');
      expect(service.activeBusiness()).toBeNull();
      expect(service.activeBusinessId()).toBeNull();
      expect(sessionStorage.getItem('recon_active_business_id')).toBeNull();
    });

    it('should invalidate active context and return to selection when GET /businesses/current returns 404', () => {
      service.selectBusiness('biz-deleted').subscribe({
        error: () => {},
      });

      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(
        { application_code: 'business_not_found', detail: 'Not found' },
        { status: 404, statusText: 'Not Found' }
      );

      expect(service.bootstrapStatus()).toBe('selection');
      expect(service.activeBusiness()).toBeNull();
      expect(service.activeBusinessId()).toBeNull();
    });
  });

  describe('Idempotent Business Creation', () => {
    it('should create business with Idempotency-Key and auto-select on success', () => {
      const createDto = {
        name: 'Nueva Bodega',
        operating_mode: 'SOLO' as const,
        currency: 'PEN' as const,
        timezone: 'America/Lima',
      };
      const key = 'idem-key-123';

      service.createBusiness(createDto, key).subscribe();

      const reqCreate = httpMock.expectOne('/api/v1/businesses');
      expect(reqCreate.request.method).toBe('POST');
      expect(reqCreate.request.headers.get('Idempotency-Key')).toBe(key);
      expect(reqCreate.request.body).toEqual(createDto);

      reqCreate.flush({
        id: 'biz-new-1',
        name: 'Nueva Bodega',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
        created_at: '2026-09-04T01:04:07Z',
        updated_at: '2026-09-04T01:04:07Z',
      });

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-new-1');
      reqCurrent.flush({
        ...sampleOwnerResponse,
        id: 'biz-new-1',
        name: 'Nueva Bodega',
      });

      expect(service.bootstrapStatus()).toBe('ready');
      expect(service.activeBusinessId()).toBe('biz-new-1');
      expect(service.businessDisplayName()).toBe('Nueva Bodega');
    });

    it('should block business creation when offline', () => {
      connectivity.setMockOnline(false);

      const caught = { err: null as Error | null };
      service.createBusiness(
        {
          name: 'Bodega Offline',
          operating_mode: 'SOLO',
          currency: 'PEN',
          timezone: 'America/Lima',
        },
        'key-offline'
      ).subscribe({
        error: (err: unknown) => {
          caught.err = err instanceof Error ? err : new Error(String(err));
        },
      });

      expect(caught.err).toBeTruthy();
      expect(caught.err?.message).toContain('Sin conexión');
      httpMock.expectNone('/api/v1/businesses');



    });
  });

  describe('Capabilities & RBAC Single Source of Truth', () => {
    it('should evaluate hasPermission directly from backend payload without duplicated frontend matrix', () => {
      service.selectBusiness('biz-worker').subscribe();

      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(sampleWorkerResponse);

      // Frontline permissions granted to worker in payload
      expect(service.hasPermission('create_sale')).toBe(true);
      expect(service.hasPermission('open_shift')).toBe(true);
      expect(service.hasPermission('create_payment_evidence')).toBe(true);

      // Governance / Audit permissions missing in worker payload
      expect(service.hasPermission('create_branch')).toBe(false);
      expect(service.hasPermission('create_register')).toBe(false);
      expect(service.hasPermission('view_financial_audit')).toBe(false);
      expect(service.hasPermission('reverse_cash_movement')).toBe(false);
    });

    it('should grant view_financial_audit to OWNER based on backend permissions', () => {
      service.selectBusiness('biz-owner').subscribe();

      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(sampleOwnerResponse);

      expect(service.hasPermission('view_financial_audit')).toBe(true);
      expect(service.hasPermission('reverse_cash_movement')).toBe(true);
      expect(service.hasPermission('create_branch')).toBe(true);
    });
  });
});
