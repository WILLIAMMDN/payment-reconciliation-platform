import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { NzMessageService } from 'ng-zorro-antd/message';
import { BehaviorSubject, Observable, isObservable, of } from 'rxjs';

import { permissionGuard, permissionsGuard } from './permission.guard';
import { BusinessContextService } from '../business/business-context.service';
import { BootstrapStatus } from '../business/active-business-state.service';

describe('permissionGuard', () => {
  let mockBusinessContext: {
    hasPermission: ReturnType<typeof vi.fn>;
    bootstrapStatus: ReturnType<typeof vi.fn>;
    bootstrapStatus$: BehaviorSubject<BootstrapStatus>;
    ensureBootstrapped: ReturnType<typeof vi.fn>;
  };
  let mockRouter: { createUrlTree: ReturnType<typeof vi.fn> };
  let mockMessage: { warning: ReturnType<typeof vi.fn> };
  let statusSubject: BehaviorSubject<BootstrapStatus>;

  const dummyRoute = {} as ActivatedRouteSnapshot;
  const dummyState = {} as RouterStateSnapshot;

  beforeEach(() => {
    statusSubject = new BehaviorSubject<BootstrapStatus>('ready');
    mockBusinessContext = {
      hasPermission: vi.fn(),
      bootstrapStatus: vi.fn().mockReturnValue('ready'),
      bootstrapStatus$: statusSubject,
      ensureBootstrapped: vi.fn().mockReturnValue(of(null)),
    };
    mockRouter = {
      createUrlTree: vi.fn().mockReturnValue('/dashboard' as unknown as UrlTree),
    };
    mockMessage = {
      warning: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: BusinessContextService, useValue: mockBusinessContext },
        { provide: Router, useValue: mockRouter },
        { provide: NzMessageService, useValue: mockMessage },
      ],
    });
  });

  it('should allow navigation when the user holds the canonical permission', () => {
    mockBusinessContext.hasPermission.mockReturnValue(true);

    const guardFn = permissionGuard('view_financial_audit');
    const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

    expect(result).toBe(true);
    expect(mockMessage.warning).not.toHaveBeenCalled();
    expect(mockRouter.createUrlTree).not.toHaveBeenCalled();
  });

  it('should deny navigation, redirect to /dashboard and warn user when permission is missing', () => {
    mockBusinessContext.hasPermission.mockReturnValue(false);

    const guardFn = permissionGuard('view_financial_audit');
    const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

    expect(result).toBe('/dashboard');
    expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/dashboard']);
    expect(mockMessage.warning).toHaveBeenCalledWith('No tienes acceso a esta sección.');
  });

  it('should require every capability for a compound workflow route', () => {
    mockBusinessContext.hasPermission.mockImplementation(
      (permission: string) => permission === 'create_digital_payment',
    );

    const guardFn = permissionsGuard('create_digital_payment', 'create_payment_evidence');
    const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

    expect(result).toBe('/dashboard');
    expect(mockBusinessContext.hasPermission).toHaveBeenCalledWith('create_digital_payment');
    expect(mockBusinessContext.hasPermission).toHaveBeenCalledWith('create_payment_evidence');
  });

  describe('Cold Bootstrap Scenarios (Case A & B)', () => {
    it('Case A: cold /reports with bootstrap loading allows route when OWNER context arrives with view_financial_audit', () => {
      // Simulate cold start: status is loading
      mockBusinessContext.bootstrapStatus.mockReturnValue('loading');
      statusSubject.next('loading');

      const guardFn = permissionGuard('view_financial_audit');
      const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

      expect(isObservable(result)).toBe(true);
      expect(mockBusinessContext.ensureBootstrapped).toHaveBeenCalled();

      let emittedValue: boolean | UrlTree | undefined;
      (result as Observable<boolean | UrlTree>).subscribe((val) => {
        emittedValue = val;
      });

      // While still loading, no authorization decision should be made
      expect(emittedValue).toBeUndefined();
      expect(mockMessage.warning).not.toHaveBeenCalled();
      expect(mockRouter.createUrlTree).not.toHaveBeenCalled();

      // OWNER context arrives with view_financial_audit permission
      mockBusinessContext.hasPermission.mockImplementation(
        (perm: string) => perm === 'view_financial_audit',
      );
      statusSubject.next('ready');

      // Now route is allowed
      expect(emittedValue).toBe(true);
      expect(mockMessage.warning).not.toHaveBeenCalled();
      expect(mockRouter.createUrlTree).not.toHaveBeenCalled();
    });

    it('Case B: cold /reports with bootstrap loading denies route when WORKER context arrives without permission', () => {
      // Simulate cold start: status is loading
      mockBusinessContext.bootstrapStatus.mockReturnValue('loading');
      statusSubject.next('loading');

      const guardFn = permissionGuard('view_financial_audit');
      const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

      expect(isObservable(result)).toBe(true);

      let emittedValue: boolean | UrlTree | undefined;
      (result as Observable<boolean | UrlTree>).subscribe((val) => {
        emittedValue = val;
      });

      expect(emittedValue).toBeUndefined();

      // WORKER context arrives without view_financial_audit
      mockBusinessContext.hasPermission.mockReturnValue(false);
      statusSubject.next('ready');

      // Now route is denied and redirected to /dashboard with friendly warning
      expect(emittedValue).toBe('/dashboard');
      expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/dashboard']);
      expect(mockMessage.warning).toHaveBeenCalledWith('No tienes acceso a esta sección.');
    });

    it('should redirect safely to /dashboard without granting access when bootstrap resolves to onboarding', () => {
      mockBusinessContext.bootstrapStatus.mockReturnValue('loading');
      statusSubject.next('loading');

      const guardFn = permissionGuard('view_financial_audit');
      const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

      let emittedValue: boolean | UrlTree | undefined;
      (result as Observable<boolean | UrlTree>).subscribe((val) => {
        emittedValue = val;
      });

      statusSubject.next('onboarding');

      expect(emittedValue).toBe('/dashboard');
      expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/dashboard']);
      expect(mockMessage.warning).not.toHaveBeenCalled();
    });

    it('should redirect safely to /dashboard without granting access when bootstrap resolves to error', () => {
      mockBusinessContext.bootstrapStatus.mockReturnValue('loading');
      statusSubject.next('loading');

      const guardFn = permissionGuard('view_financial_audit');
      const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

      let emittedValue: boolean | UrlTree | undefined;
      (result as Observable<boolean | UrlTree>).subscribe((val) => {
        emittedValue = val;
      });

      statusSubject.next('error');

      expect(emittedValue).toBe('/dashboard');
      expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/dashboard']);
    });
  });

  describe('Team Management manage_members capability enforcement', () => {
    it('allows access to /team when current business permissions include manage_members (OWNER)', () => {
      mockBusinessContext.hasPermission.mockImplementation(
        (perm: string) => perm === 'manage_members',
      );

      const guardFn = permissionGuard('manage_members');
      const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

      expect(result).toBe(true);
      expect(mockMessage.warning).not.toHaveBeenCalled();
      expect(mockRouter.createUrlTree).not.toHaveBeenCalled();
    });

    it('denies access to /team and redirects to /dashboard when manage_members is missing (ADMIN/WORKER)', () => {
      mockBusinessContext.hasPermission.mockReturnValue(false);

      const guardFn = permissionGuard('manage_members');
      const result = TestBed.runInInjectionContext(() => guardFn(dummyRoute, dummyState));

      expect(result).toBe('/dashboard');
      expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/dashboard']);
      expect(mockMessage.warning).toHaveBeenCalledWith('No tienes acceso a esta sección.');
    });
  });
});
