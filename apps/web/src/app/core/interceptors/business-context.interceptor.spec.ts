import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors, HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { businessContextInterceptor } from './business-context.interceptor';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { ActiveBusinessState } from '../business/active-business-state.service';

describe('businessContextInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let activeState: ActiveBusinessState;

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
        ActiveBusinessState,
        provideHttpClient(withInterceptors([businessContextInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    activeState = TestBed.inject(ActiveBusinessState);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should NOT attach X-Business-Id to bootstrap POST /api/v1/businesses', () => {
    activeState.setActiveBusinessId('active-biz-123');

    http.post('/api/v1/businesses', { name: 'Test' }).subscribe();

    const req = httpMock.expectOne('/api/v1/businesses');
    expect(req.request.headers.has('X-Business-Id')).toBe(false);
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush({});
  });

  it('should NOT attach X-Business-Id to bootstrap GET /api/v1/businesses', () => {
    activeState.setActiveBusinessId('active-biz-123');

    http.get('/api/v1/businesses').subscribe();

    const req = httpMock.expectOne('/api/v1/businesses');
    expect(req.request.headers.has('X-Business-Id')).toBe(false);
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush([]);
  });

  it('should attach active business ID from ActiveBusinessState to tenant endpoints', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.get('/api/v1/businesses/current').subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('X-Business-Id')).toBe('active-biz-456');
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush({});
  });

  it('should fallback to devContext.defaultBusinessId when no active business is set', () => {
    activeState.setActiveBusinessId(null);

    http.get('/api/v1/businesses/current').subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('X-Business-Id')).toBe('00000000-0000-0000-0000-000000000001');
    req.flush({});
  });

  it('should preserve caller-provided X-Business-Id and not overwrite it', () => {
    activeState.setActiveBusinessId('active-biz-456');
    const customBusinessId = '11111111-2222-3333-4444-555555555555';
    const headers = new HttpHeaders().set('X-Business-Id', customBusinessId);

    http.get('/api/v1/businesses/current', { headers }).subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('X-Business-Id')).toBe(customBusinessId);
    req.flush({});
  });

  it('should not attach tenant headers to external URLs (e.g. MinIO/S3)', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.put('http://localhost:9000/recon-bucket/file.jpg', {}).subscribe();

    const req = httpMock.expectOne('http://localhost:9000/recon-bucket/file.jpg');
    expect(req.request.headers.has('X-Business-Id')).toBe(false);
    expect(req.request.headers.has('X-Development-User-Id')).toBe(false);
    req.flush({});
  });

  it('should NOT attach X-Business-Id to public preview GET /api/v1/invitations/:token', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.get('/api/v1/invitations/test-token-123').subscribe();

    const req = httpMock.expectOne('/api/v1/invitations/test-token-123');
    expect(req.request.headers.has('X-Business-Id')).toBe(false);
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush({});
  });

  it('should NOT attach X-Business-Id to accept POST /api/v1/invitations/:token/accept', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.post('/api/v1/invitations/test-token-123/accept', {}).subscribe();

    const req = httpMock.expectOne('/api/v1/invitations/test-token-123/accept');
    expect(req.request.headers.has('X-Business-Id')).toBe(false);
    expect(req.request.headers.get('X-Development-User-Id')).toBe('00000000-0000-0000-0000-000000000002');
    req.flush({});
  });

  it('should attach X-Business-Id to authenticated GET /api/v1/team/members', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.get('/api/v1/team/members').subscribe();

    const req = httpMock.expectOne('/api/v1/team/members');
    expect(req.request.headers.get('X-Business-Id')).toBe('active-biz-456');
    req.flush([]);
  });

  it('should attach X-Business-Id to authenticated PATCH /api/v1/team/members/:membership_id', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.patch('/api/v1/team/members/mem-1', { role: 'ADMIN' }).subscribe();

    const req = httpMock.expectOne('/api/v1/team/members/mem-1');
    expect(req.request.headers.get('X-Business-Id')).toBe('active-biz-456');
    req.flush({});
  });

  it('should attach X-Business-Id to authenticated GET/POST /api/v1/team/invitations', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.get('/api/v1/team/invitations').subscribe();
    const listReq = httpMock.expectOne('/api/v1/team/invitations');
    expect(listReq.request.headers.get('X-Business-Id')).toBe('active-biz-456');
    listReq.flush([]);

    http.post('/api/v1/team/invitations', { email: 'a@b.com', role: 'WORKER' }).subscribe();
    const createReq = httpMock.expectOne('/api/v1/team/invitations');
    expect(createReq.request.headers.get('X-Business-Id')).toBe('active-biz-456');
    createReq.flush({});
  });

  it('should attach X-Business-Id to authenticated POST /api/v1/team/invitations/:id/revoke (not treated as public)', () => {
    activeState.setActiveBusinessId('active-biz-456');

    http.post('/api/v1/team/invitations/inv-1/revoke', {}).subscribe();

    const req = httpMock.expectOne('/api/v1/team/invitations/inv-1/revoke');
    expect(req.request.headers.get('X-Business-Id')).toBe('active-biz-456');
    req.flush({});
  });
});
