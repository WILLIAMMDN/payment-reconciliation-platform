import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';

import { BusinessContextService } from './business-context.service';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { CurrentBusinessResponse } from './current-business.model';

describe('BusinessContextService', () => {
  let service: BusinessContextService;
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
        BusinessContextService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(BusinessContextService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should call GET /api/v1/businesses/current and map snake_case to camelCase', () => {
    const rawResponse: CurrentBusinessResponse = {
      id: '00000000-0000-0000-0000-000000000001',
      name: 'Bodega San José',
      currency: 'PEN',
      timezone: 'America/Lima',
      created_at: '2026-09-04T01:04:07Z',
      updated_at: '2026-09-04T01:04:07Z',
    };

    service.getCurrentBusiness().subscribe((business) => {
      expect(business.id).toBe('00000000-0000-0000-0000-000000000001');
      expect(business.name).toBe('Bodega San José');
      expect(business.currency).toBe('PEN');
      expect(business.timezone).toBe('America/Lima');
      expect(business.createdAt).toBe('2026-09-04T01:04:07Z');
      expect(business.updatedAt).toBe('2026-09-04T01:04:07Z');
    });

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.method).toBe('GET');
    req.flush(rawResponse);
  });

  it('should propagate errors when the API fails', () => {
    let errorCaught: unknown = null;

    service.getCurrentBusiness().subscribe({
      next: () => {
        throw new Error('Expected an error, but received success');
      },
      error: (err) => {
        errorCaught = err;
      },
    });

    const req = httpMock.expectOne('/api/v1/businesses/current');
    req.flush(
      { application_code: 'business_access_denied', detail: 'Access denied' },
      { status: 403, statusText: 'Forbidden' }
    );

    expect(errorCaught).toBeTruthy();
  });
});
