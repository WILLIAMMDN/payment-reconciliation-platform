import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { authInterceptor } from './auth.interceptor';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { AuthSessionService } from '../auth/auth-session.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let mockAuth: { getAccessToken: ReturnType<typeof vi.fn>; signOut: ReturnType<typeof vi.fn> };

  function configure(environment: AppConfig['environment'], token: string | null) {
    const config: AppConfig = {
      appName: 'Test App',
      appVersion: '1.0.0',
      environment,
      apiBaseUrl: '/api/v1',
      telemetryEnabled: false,
      devContext: { defaultBusinessId: '', defaultUserId: '' },
    };

    mockAuth = {
      getAccessToken: vi.fn().mockReturnValue(token),
      signOut: vi.fn().mockReturnValue({ subscribe: vi.fn() }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: config },
        { provide: AuthSessionService, useValue: mockAuth },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    httpMock.verify();
  });

  it('attaches Authorization: Bearer to internal API requests when a session token exists', () => {
    configure('production', 'token-abc');

    http.get('/api/v1/businesses/current').subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-abc');
    req.flush({});
  });

  it('does not attach Authorization when there is no session token', () => {
    configure('production', null);

    http.get('/api/v1/businesses/current').subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('does not attach Authorization to external destinations (e.g. MinIO/S3)', () => {
    configure('production', 'token-abc');

    http.put('http://localhost:9000/recon-bucket/file.jpg', {}).subscribe();

    const req = httpMock.expectOne('http://localhost:9000/recon-bucket/file.jpg');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('preserves a caller-provided Authorization header', () => {
    configure('production', 'token-abc');

    http
      .get('/api/v1/businesses/current', {
        headers: { Authorization: 'Bearer custom-token' },
      })
      .subscribe();

    const req = httpMock.expectOne('/api/v1/businesses/current');
    expect(req.request.headers.get('Authorization')).toBe('Bearer custom-token');
    req.flush({});
  });

  it('signs out on 401 from the internal API outside development', () => {
    configure('production', 'token-abc');

    http.get('/api/v1/businesses/current').subscribe({ error: () => {} });

    const req = httpMock.expectOne('/api/v1/businesses/current');
    req.flush({ detail: 'unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    expect(mockAuth.signOut).toHaveBeenCalled();
  });

  it('does not sign out on 401 in development', () => {
    configure('development', 'token-abc');

    http.get('/api/v1/businesses/current').subscribe({ error: () => {} });

    const req = httpMock.expectOne('/api/v1/businesses/current');
    req.flush({ detail: 'unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
});
