import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { BehaviorSubject, Observable, isObservable } from 'rxjs';

import { authGuard } from './auth.guard';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { AuthSessionService } from '../auth/auth-session.service';
import { AuthStatus } from '../auth/auth-session.model';

describe('authGuard', () => {
  const dummyRoute = {} as ActivatedRouteSnapshot;
  const dummyState = { url: '/reports' } as RouterStateSnapshot;

  function configure(environment: AppConfig['environment']) {
    const config: AppConfig = {
      appName: 'Test App',
      appVersion: '1.0.0',
      environment,
      apiBaseUrl: '/api/v1',
      telemetryEnabled: false,
      devContext: { defaultBusinessId: '', defaultUserId: '' },
    };

    const statusSubject = new BehaviorSubject<AuthStatus>('unauthenticated');
    const mockAuth = {
      status: vi.fn(() => statusSubject.value),
      status$: statusSubject,
      isAuthenticated: vi.fn(() => statusSubject.value === 'authenticated'),
      ensureInitialized: vi.fn().mockReturnValue(statusSubject.asObservable()),
    };
    const mockRouter = {
      createUrlTree: vi.fn().mockReturnValue('/login' as unknown as UrlTree),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: AuthSessionService, useValue: mockAuth },
        { provide: Router, useValue: mockRouter },
      ],
    });

    return { statusSubject, mockAuth, mockRouter };
  }

  it('passes through unconditionally in development, regardless of auth state', () => {
    const { mockAuth } = configure('development');

    const result = TestBed.runInInjectionContext(() => authGuard(dummyRoute, dummyState));

    expect(result).toBe(true);
    expect(mockAuth.isAuthenticated).not.toHaveBeenCalled();
  });

  it('allows navigation in production when the session is already authenticated', () => {
    const { statusSubject } = configure('production');
    statusSubject.next('authenticated');

    const result = TestBed.runInInjectionContext(() => authGuard(dummyRoute, dummyState));

    expect(result).toBe(true);
  });

  it('redirects to /login with returnUrl in production when unauthenticated', () => {
    const { mockRouter } = configure('production');

    const result = TestBed.runInInjectionContext(() => authGuard(dummyRoute, dummyState));

    expect(result).toBe('/login');
    expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/reports' },
    });
  });

  it('waits for cold-start session restore before deciding in staging', () => {
    const { statusSubject, mockAuth } = configure('staging');
    statusSubject.next('loading');

    const result = TestBed.runInInjectionContext(() => authGuard(dummyRoute, dummyState));

    expect(isObservable(result)).toBe(true);
    expect(mockAuth.ensureInitialized).toHaveBeenCalled();

    let emitted: boolean | UrlTree | undefined;
    (result as Observable<boolean | UrlTree>).subscribe((val) => (emitted = val));

    expect(emitted).toBeUndefined();

    statusSubject.next('authenticated');

    expect(emitted).toBe(true);
  });
});
