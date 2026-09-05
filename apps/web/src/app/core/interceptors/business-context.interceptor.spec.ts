import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors, HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { businessContextInterceptor } from './business-context.interceptor';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';

describe('businessContextInterceptor', () => {
  let http: HttpClient;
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
        provideHttpClient(withInterceptors([businessContextInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should attach X-Business-Id and X-Development-User-Id to internal API requests', () => {
    http.get('/api/v1/businesses/current').subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('X-Business-Id')).toBe('00000000-0000-0000-0000-000000000001');
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush({});
  });

  it('should preserve caller-provided X-Business-Id and not overwrite it', () => {
    const customBusinessId = '11111111-2222-3333-4444-555555555555';
    const headers = new HttpHeaders().set('X-Business-Id', customBusinessId);

    http.get('/api/v1/businesses/current', { headers }).subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('X-Business-Id')).toBe(customBusinessId);
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush({});
  });

  it('should not attach development headers to external non-API requests', () => {
    http.get('https://example.com/api/data').subscribe();

    const req = httpMock.expectOne('https://example.com/api/data');
    expect(req.request.headers.has('X-Business-Id')).toBe(false);
    expect(req.request.headers.has('X-Development-User-Id')).toBe(false);
    req.flush({});
  });
});
