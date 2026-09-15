import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { RegistersApiService } from './registers-api.service';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { BranchRead, RegisterRead } from './registers-http.models';

describe('RegistersApiService (Provisioning and WORKER safety)', () => {
  let service: RegistersApiService;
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
        RegistersApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(RegistersApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('ensureBranchAndRegister with canProvision=false (WORKER role)', () => {
    it('issues 0 POST /branches and 0 POST /registers when no branches exist', () => {
      service.ensureBranchAndRegister(false).subscribe((result) => {
        expect(result.branch).toBeNull();
        expect(result.register).toBeNull();
      });

      // Expect exactly 1 GET /branches
      const getReq = httpMock.expectOne('/api/v1/branches');
      expect(getReq.request.method).toBe('GET');
      getReq.flush([]);

      // Verify no further requests (0 POST /branches, 0 POST /registers)
    });

    it('issues 0 POST /registers when branch exists but no registers exist', () => {
      const mockBranch: BranchRead = {
        id: 'branch-111',
        business_id: 'biz-1',
        name: 'Sede Centro',
        address_text: 'Av. Principal 123',
        status: 'ACTIVE',
        created_at: '2026-09-01T00:00:00Z',
        updated_at: '2026-09-01T00:00:00Z',
      };

      service.ensureBranchAndRegister(false).subscribe((result) => {
        expect(result.branch).toEqual(mockBranch);
        expect(result.register).toBeNull();
      });

      const branchReq = httpMock.expectOne('/api/v1/branches');
      expect(branchReq.request.method).toBe('GET');
      branchReq.flush([mockBranch]);

      const registerReq = httpMock.expectOne('/api/v1/registers?branch_id=branch-111');
      expect(registerReq.request.method).toBe('GET');
      registerReq.flush([]);

      // Zero POST calls
    });

    it('returns existing branch and register with 0 POST calls when both exist', () => {
      const mockBranch: BranchRead = {
        id: 'branch-111',
        business_id: 'biz-1',
        name: 'Sede Centro',
        address_text: 'Av. Principal 123',
        status: 'ACTIVE',
        created_at: '2026-09-01T00:00:00Z',
        updated_at: '2026-09-01T00:00:00Z',
      };

      const mockRegister: RegisterRead = {
        id: 'reg-222',
        business_id: 'biz-1',
        branch_id: 'branch-111',
        name: 'Caja 01',
        code: 'CAJA-01',
        status: 'ACTIVE',
        created_at: '2026-09-01T00:00:00Z',
        updated_at: '2026-09-01T00:00:00Z',
      };

      service.ensureBranchAndRegister(false).subscribe((result) => {
        expect(result.branch).toEqual(mockBranch);
        expect(result.register).toEqual(mockRegister);
      });

      const branchReq = httpMock.expectOne('/api/v1/branches');
      expect(branchReq.request.method).toBe('GET');
      branchReq.flush([mockBranch]);

      const registerReq = httpMock.expectOne('/api/v1/registers?branch_id=branch-111');
      expect(registerReq.request.method).toBe('GET');
      registerReq.flush([mockRegister]);
    });
  });

  describe('ensureBranchAndRegister with canProvision=true (ADMIN/OWNER role)', () => {
    it('provisions branch and register when none exist', () => {
      const createdBranch: BranchRead = {
        id: 'branch-new',
        business_id: 'biz-1',
        name: 'Sede Principal',
        address_text: 'Sede Principal',
        status: 'ACTIVE',
        created_at: '2026-09-01T00:00:00Z',
        updated_at: '2026-09-01T00:00:00Z',
      };

      const createdRegister: RegisterRead = {
        id: 'reg-new',
        business_id: 'biz-1',
        branch_id: 'branch-new',
        name: 'Caja 01',
        code: 'CAJA-01',
        status: 'ACTIVE',
        created_at: '2026-09-01T00:00:00Z',
        updated_at: '2026-09-01T00:00:00Z',
      };

      service.ensureBranchAndRegister(true).subscribe((result) => {
        expect(result.branch).toEqual(createdBranch);
        expect(result.register).toEqual(createdRegister);
      });

      const listBranchReq = httpMock.expectOne('/api/v1/branches');
      expect(listBranchReq.request.method).toBe('GET');
      listBranchReq.flush([]);

      const postBranchReq = httpMock.expectOne('/api/v1/branches');
      expect(postBranchReq.request.method).toBe('POST');
      postBranchReq.flush(createdBranch);

      const listRegReq = httpMock.expectOne('/api/v1/registers?branch_id=branch-new');
      expect(listRegReq.request.method).toBe('GET');
      listRegReq.flush([]);

      const postRegReq = httpMock.expectOne('/api/v1/registers');
      expect(postRegReq.request.method).toBe('POST');
      postRegReq.flush(createdRegister);
    });
  });

  describe('Lifecycle and update HTTP endpoints', () => {
    const mockBranch: BranchRead = {
      id: 'branch-100',
      business_id: 'biz-1',
      name: 'Sucursal Miraflores',
      address_text: 'Av. Larco 100',
      status: 'ACTIVE',
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };

    const mockRegister: RegisterRead = {
      id: 'reg-200',
      business_id: 'biz-1',
      branch_id: 'branch-100',
      name: 'Caja 01',
      code: 'CAJA-01',
      status: 'ACTIVE',
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };

    it('getBranch calls GET /branches/{id}', () => {
      service.getBranch('branch-100').subscribe((b) => expect(b).toEqual(mockBranch));
      const req = httpMock.expectOne('/api/v1/branches/branch-100');
      expect(req.request.method).toBe('GET');
      req.flush(mockBranch);
    });

    it('updateBranch calls PATCH /branches/{id}', () => {
      const payload = { name: 'Sucursal Renombrada', address_text: 'Calle Nueva 123' };
      service.updateBranch('branch-100', payload).subscribe((b) => expect(b.name).toBe('Sucursal Renombrada'));
      const req = httpMock.expectOne('/api/v1/branches/branch-100');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual(payload);
      req.flush({ ...mockBranch, ...payload });
    });

    it('activateBranch calls POST /branches/{id}/activate', () => {
      service.activateBranch('branch-100').subscribe((b) => expect(b.status).toBe('ACTIVE'));
      const req = httpMock.expectOne('/api/v1/branches/branch-100/activate');
      expect(req.request.method).toBe('POST');
      req.flush(mockBranch);
    });

    it('deactivateBranch calls POST /branches/{id}/deactivate', () => {
      service.deactivateBranch('branch-100').subscribe((b) => expect(b.status).toBe('INACTIVE'));
      const req = httpMock.expectOne('/api/v1/branches/branch-100/deactivate');
      expect(req.request.method).toBe('POST');
      req.flush({ ...mockBranch, status: 'INACTIVE' });
    });

    it('getRegister calls GET /registers/{id}', () => {
      service.getRegister('reg-200').subscribe((r) => expect(r).toEqual(mockRegister));
      const req = httpMock.expectOne('/api/v1/registers/reg-200');
      expect(req.request.method).toBe('GET');
      req.flush(mockRegister);
    });

    it('updateRegister calls PATCH /registers/{id}', () => {
      const payload = { name: 'Caja Principal', code: 'CAJA-01P' };
      service.updateRegister('reg-200', payload).subscribe((r) => expect(r.name).toBe('Caja Principal'));
      const req = httpMock.expectOne('/api/v1/registers/reg-200');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual(payload);
      req.flush({ ...mockRegister, ...payload });
    });

    it('activateRegister calls POST /registers/{id}/activate', () => {
      service.activateRegister('reg-200').subscribe((r) => expect(r.status).toBe('ACTIVE'));
      const req = httpMock.expectOne('/api/v1/registers/reg-200/activate');
      expect(req.request.method).toBe('POST');
      req.flush(mockRegister);
    });

    it('deactivateRegister calls POST /registers/{id}/deactivate', () => {
      service.deactivateRegister('reg-200').subscribe((r) => expect(r.status).toBe('INACTIVE'));
      const req = httpMock.expectOne('/api/v1/registers/reg-200/deactivate');
      expect(req.request.method).toBe('POST');
      req.flush({ ...mockRegister, status: 'INACTIVE' });
    });
  });
});
