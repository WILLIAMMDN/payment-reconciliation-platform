import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';

import { BusinessContextService } from './business-context.service';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { CurrentBusinessResponse, UserBusiness } from './current-business.model';
import { InMemorySessionStore } from '../session/in-memory-session.store';
import { ShiftContextService } from '../shifts/shift-context.service';
import { ConnectivityService } from '../connectivity/connectivity.service';
import { OperationalFeedService } from '../operations/operational-feed.service';

describe('BusinessContextService', () => {
  let service: BusinessContextService;
  let httpMock: HttpTestingController;
  let sessionStore: InMemorySessionStore;
  let shiftContext: ShiftContextService;
  let connectivity: ConnectivityService;
  let operationalFeed: { invalidate: ReturnType<typeof vi.fn> };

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
      'view_sale',
      'view_payment',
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
      'view_sale',
      'view_payment',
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
      initShiftForBusiness: vi.fn().mockReturnValue(of(null)),
      loadCurrentShift: vi.fn().mockReturnValue(of(null)),
    };
    const mockStore = {
      clearTenantData: vi.fn(),
    };
    const mockFeed = {
      invalidate: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        BusinessContextService,
        { provide: InMemorySessionStore, useValue: mockStore },
        { provide: ShiftContextService, useValue: mockShift },
        { provide: OperationalFeedService, useValue: mockFeed },
        ConnectivityService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(BusinessContextService);
    httpMock = TestBed.inject(HttpTestingController);
    sessionStore = TestBed.inject(InMemorySessionStore);
    shiftContext = TestBed.inject(ShiftContextService);
    operationalFeed = mockFeed;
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
        { status: 500, statusText: 'Server Error' },
      );

      expect(service.bootstrapStatus()).toBe('error');
      expect(service.errorMessage()).toBeTruthy();
      expect(service.availableBusinesses()).toEqual([]);
    });

    it('Case C: single business bootstrap where GET /businesses/current returns 403 invalidates context without unhandled subscription error', () => {
      const singleBiz: UserBusiness = {
        id: 'biz-forbidden',
        name: 'Bodega Prohibida',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
      };

      let completed = false;
      let emittedValue: unknown = 'unemitted';
      service.bootstrap().subscribe({
        next: (val) => {
          emittedValue = val;
        },
        complete: () => {
          completed = true;
        },
      });

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush([singleBiz]);

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-forbidden');
      reqCurrent.flush(
        { application_code: 'business_access_denied', detail: 'No tienes acceso a este negocio' },
        { status: 403, statusText: 'Forbidden' },
      );

      expect(completed).toBe(true);
      expect(emittedValue).toBeNull();
      expect(service.bootstrapStatus()).toBe('selection');
      expect(service.activeBusiness()).toBeNull();
      expect(service.activeBusinessId()).toBeNull();
      expect(sessionStorage.getItem('recon_active_business_id')).toBeNull();
      expect(service.errorMessage()).toBe(
        'El negocio seleccionado ya no está disponible o no tienes acceso.',
      );
    });

    it('Case D: single business bootstrap where GET /businesses/current returns 500 sets coherent error state without detached error', () => {
      const singleBiz: UserBusiness = {
        id: 'biz-server-err',
        name: 'Bodega Inalcanzable',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
      };

      let completed = false;
      let emittedValue: unknown = 'unemitted';
      service.bootstrap().subscribe({
        next: (val) => {
          emittedValue = val;
        },
        complete: () => {
          completed = true;
        },
      });

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush([singleBiz]);

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      reqCurrent.flush(
        { detail: 'Internal server error' },
        { status: 500, statusText: 'Server Error' },
      );

      expect(completed).toBe(true);
      expect(emittedValue).toBeNull();
      expect(service.bootstrapStatus()).toBe('error');
      expect(service.activeBusiness()).toBeNull();
      expect(service.activeBusinessId()).toBeNull();
      expect(service.errorMessage()).toBeTruthy();
    });

    it('Case E: multiple businesses with stored valid ID where /current fails transitions coherently without detached subscription', () => {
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

      let completed = false;
      let emittedValue: unknown = 'unemitted';
      service.bootstrap().subscribe({
        next: (val) => {
          emittedValue = val;
        },
        complete: () => {
          completed = true;
        },
      });

      const reqList = httpMock.expectOne('/api/v1/businesses');
      reqList.flush(multiple);

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-2');
      reqCurrent.flush(
        { detail: 'Database connection failed' },
        { status: 500, statusText: 'Server Error' },
      );

      expect(completed).toBe(true);
      expect(emittedValue).toBeNull();
      expect(service.bootstrapStatus()).toBe('error');
      expect(service.activeBusiness()).toBeNull();
    });

    it('should share in-flight bootstrap observable across concurrent subscribers and avoid duplicate requests', () => {
      let emittedCount = 0;
      service.bootstrap().subscribe(() => emittedCount++);
      service.ensureBootstrapped().subscribe(() => emittedCount++);

      // Exactly 1 request initiated
      const req = httpMock.expectOne('/api/v1/businesses');
      req.flush([]);

      expect(emittedCount).toBe(2);
      expect(service.bootstrapStatus()).toBe('onboarding');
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

      expect(shiftContext.initShiftForBusiness).toHaveBeenCalledWith('biz-2', false);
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
        { status: 403, statusText: 'Forbidden' },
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
        { status: 404, statusText: 'Not Found' },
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
      service
        .createBusiness(
          {
            name: 'Bodega Offline',
            operating_mode: 'SOLO',
            currency: 'PEN',
            timezone: 'America/Lima',
          },
          'key-offline',
        )
        .subscribe({
          error: (err: unknown) => {
            caught.err = err instanceof Error ? err : new Error(String(err));
          },
        });

      expect(caught.err).toBeTruthy();
      expect(caught.err?.message).toContain('Sin conexión');
      httpMock.expectNone('/api/v1/businesses');
    });

    it('Case F: POST /businesses returns 201 then GET /businesses/current fails does NOT retry POST, has no naked RxJS error, and sets coherent state', () => {
      const createDto = {
        name: 'Bodega Fallida',
        operating_mode: 'SOLO' as const,
        currency: 'PEN' as const,
        timezone: 'America/Lima',
      };
      const key = 'idem-fail-post-then-current';

      let completed = false;
      let emittedResult: unknown = null;
      service.createBusiness(createDto, key).subscribe({
        next: (res) => {
          emittedResult = res;
        },
        complete: () => {
          completed = true;
        },
      });

      const reqCreate = httpMock.expectOne('/api/v1/businesses');
      expect(reqCreate.request.method).toBe('POST');
      expect(reqCreate.request.headers.get('Idempotency-Key')).toBe(key);

      reqCreate.flush({
        id: 'biz-created-201',
        name: 'Bodega Fallida',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
        created_at: '2026-09-04T01:04:07Z',
        updated_at: '2026-09-04T01:04:07Z',
      });

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-created-201');
      reqCurrent.flush(
        { detail: 'Internal failure loading context' },
        { status: 500, statusText: 'Internal Server Error' },
      );

      // Invariant: Business creation is NOT retried/duplicated
      httpMock.expectNone('/api/v1/businesses');

      // Completed without naked RxJS error
      expect(completed).toBe(true);
      expect(emittedResult).toBeTruthy();
      expect((emittedResult as { id: string }).id).toBe('biz-created-201');

      // Available businesses contains the created business
      expect(service.availableBusinesses().some((b) => b.id === 'biz-created-201')).toBe(true);

      // Active context was not set
      expect(service.activeBusiness()).toBeNull();

      // Error status and coherent user-facing recovery message
      expect(service.bootstrapStatus()).toBe('error');
      expect(service.errorMessage()).toBe(
        'El negocio se registró, pero no pudimos cargarlo. Intenta volver a entrar.',
      );
    });

    it('Case G: successful create completes POST -> current context -> ready', () => {
      const createDto = {
        name: 'Bodega Exitosa',
        operating_mode: 'SOLO' as const,
        currency: 'PEN' as const,
        timezone: 'America/Lima',
      };
      const key = 'idem-success-flow';

      let result: unknown = null;
      service.createBusiness(createDto, key).subscribe((res) => {
        result = res;
      });

      const reqCreate = httpMock.expectOne('/api/v1/businesses');
      reqCreate.flush({
        id: 'biz-g-1',
        name: 'Bodega Exitosa',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
        created_at: '2026-09-04T01:04:07Z',
        updated_at: '2026-09-04T01:04:07Z',
      });

      const reqCurrent = httpMock.expectOne('/api/v1/businesses/current');
      expect(reqCurrent.request.headers.get('X-Business-Id')).toBe('biz-g-1');
      reqCurrent.flush({
        ...sampleOwnerResponse,
        id: 'biz-g-1',
        name: 'Bodega Exitosa',
      });

      expect(result).toBeTruthy();
      expect((result as { id: string }).id).toBe('biz-g-1');
      expect(service.bootstrapStatus()).toBe('ready');
      expect(service.activeBusinessId()).toBe('biz-g-1');
      expect(service.activeBusiness()?.name).toBe('Bodega Exitosa');
      expect(service.hasPermission('view_financial_audit')).toBe(true);
    });
  });

  describe('Effective capabilities single source of truth', () => {
    it('should evaluate hasPermission directly from backend payload without duplicated frontend matrix', () => {
      service.selectBusiness('biz-worker').subscribe();

      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(sampleWorkerResponse);

      expect(shiftContext.initShiftForBusiness).toHaveBeenCalledWith('biz-2', false);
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

      expect(shiftContext.initShiftForBusiness).toHaveBeenCalledWith('biz-1', true);
      expect(service.hasPermission('view_financial_audit')).toBe(true);
      expect(service.hasPermission('reverse_cash_movement')).toBe(true);
      expect(service.hasPermission('create_branch')).toBe(true);
    });

    it('should invalidate operational feed when selectBusiness is executed', () => {
      service.selectBusiness('biz-1').subscribe();
      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(sampleOwnerResponse);

      expect(operationalFeed.invalidate).toHaveBeenCalled();
      expect(sessionStore.clearTenantData).toHaveBeenCalled();
      expect(shiftContext.reset).toHaveBeenCalled();
    });

    it('updateCurrentBusiness should send PATCH /businesses/current and update activeBusiness and availableBusinesses', () => {
      const updatePayload = {
        name: 'Bodega San José Renovada',
        timezone: 'America/Lima',
        operating_mode: 'TEAM' as const,
      };

      service.updateCurrentBusiness(updatePayload).subscribe((res) => {
        expect(res.name).toBe('Bodega San José Renovada');
        expect(res.operating_mode).toBe('TEAM');
      });

      const req = httpMock.expectOne('/api/v1/businesses/current');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual(updatePayload);

      req.flush({
        ...sampleOwnerResponse,
        name: 'Bodega San José Renovada',
        operating_mode: 'TEAM',
      });

      expect(service.activeBusiness()?.name).toBe('Bodega San José Renovada');
      expect(service.activeBusiness()?.operating_mode).toBe('TEAM');
    });

    it('should default workflow_mode to FULL when not provided by backend and expose workflow signals', () => {
      service.selectBusiness('biz-1').subscribe();
      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush(sampleOwnerResponse);

      expect(service.workflowMode()).toBe('FULL');
      expect(service.isFullMode()).toBe('FULL' === 'FULL');
      expect(service.isDigitalOnlyMode()).toBe(false);
    });

    it('should correctly project DIGITAL_ONLY workflow_mode and not require shift context to succeed', () => {
      service.selectBusiness('biz-digital').subscribe();
      const req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush({
        ...sampleOwnerResponse,
        id: 'biz-digital',
        workflow_mode: 'DIGITAL_ONLY',
      });

      expect(service.workflowMode()).toBe('DIGITAL_ONLY');
      expect(service.isDigitalOnlyMode()).toBe(true);
      expect(service.isFullMode()).toBe(false);
      expect(shiftContext.initShiftForBusiness).not.toHaveBeenCalled();
      expect(shiftContext.reset).toHaveBeenCalled();
    });

    it('INVARIANT: SOLO vs TEAM does not change backend permissions', () => {
      service.selectBusiness('biz-solo').subscribe();
      let req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush({
        ...sampleOwnerResponse,
        operating_mode: 'SOLO',
      });
      const soloPerms = [...service.permissions()];

      service.selectBusiness('biz-team').subscribe();
      req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush({
        ...sampleOwnerResponse,
        operating_mode: 'TEAM',
      });
      const teamPerms = [...service.permissions()];

      expect(soloPerms).toEqual(teamPerms);
    });

    it('recalculates effective capabilities when switching from FULL to DIGITAL_ONLY', () => {
      service.selectBusiness('biz-full').subscribe();
      let req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush({
        ...sampleOwnerResponse,
        workflow_mode: 'FULL',
      });
      const fullPerms = [...service.permissions()];

      service.selectBusiness('biz-digital').subscribe();
      req = httpMock.expectOne('/api/v1/businesses/current');
      req.flush({
        ...sampleOwnerResponse,
        workflow_mode: 'DIGITAL_ONLY',
        permissions: [
          'create_branch',
          'view_branch',
          'view_payment',
          'create_digital_payment',
          'create_payment_evidence',
          'review_payment_evidence',
          'view_financial_audit',
        ],
      });
      const digitalPerms = [...service.permissions()];

      expect(fullPerms).toContain('create_sale');
      expect(digitalPerms).not.toContain('create_sale');
      expect(digitalPerms).not.toContain('open_shift');
      expect(digitalPerms).toContain('create_digital_payment');
      expect(service.workflowMode()).toBe('DIGITAL_ONLY');
      expect(shiftContext.initShiftForBusiness).toHaveBeenCalledTimes(1);
    });

    it('createBusiness should pass workflow_mode in payload and store it in availableBusinesses', () => {
      const createDto = {
        name: 'Bodega Digital',
        operating_mode: 'SOLO' as const,
        workflow_mode: 'DIGITAL_ONLY' as const,
        currency: 'PEN' as const,
        timezone: 'America/Lima',
      };

      service.createBusiness(createDto, 'idem-key-123').subscribe();

      const postReq = httpMock.expectOne('/api/v1/businesses');
      expect(postReq.request.method).toBe('POST');
      expect(postReq.request.body.workflow_mode).toBe('DIGITAL_ONLY');

      postReq.flush({
        id: 'new-biz-id',
        name: 'Bodega Digital',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        workflow_mode: 'DIGITAL_ONLY',
        role: 'OWNER',
        created_at: '2026-09-15T00:00:00Z',
        updated_at: '2026-09-15T00:00:00Z',
      });

      const currentReq = httpMock.expectOne('/api/v1/businesses/current');
      currentReq.flush({
        id: 'new-biz-id',
        name: 'Bodega Digital',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        workflow_mode: 'DIGITAL_ONLY',
        role: 'OWNER',
        permissions: sampleOwnerResponse.permissions,
        created_at: '2026-09-15T00:00:00Z',
        updated_at: '2026-09-15T00:00:00Z',
      });

      expect(service.workflowMode()).toBe('DIGITAL_ONLY');
      expect(service.isDigitalOnlyMode()).toBe(true);
      const bizInList = service.availableBusinesses().find((b) => b.id === 'new-biz-id');
      expect(bizInList?.workflow_mode).toBe('DIGITAL_ONLY');
    });

    it('updateCurrentBusiness should support updating workflow_mode', () => {
      const updatePayload = {
        workflow_mode: 'DIGITAL_ONLY' as const,
      };

      service.updateCurrentBusiness(updatePayload).subscribe();

      const req = httpMock.expectOne('/api/v1/businesses/current');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual(updatePayload);

      req.flush({
        ...sampleOwnerResponse,
        workflow_mode: 'DIGITAL_ONLY',
      });

      expect(service.workflowMode()).toBe('DIGITAL_ONLY');
      expect(service.isDigitalOnlyMode()).toBe(true);
    });
  });
});
