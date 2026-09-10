import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';
import { NzMessageService } from 'ng-zorro-antd/message';

import { permissionGuard } from './permission.guard';
import { BusinessContextService } from '../business/business-context.service';

describe('permissionGuard', () => {
  let mockBusinessContext: { hasPermission: ReturnType<typeof vi.fn> };
  let mockRouter: { createUrlTree: ReturnType<typeof vi.fn> };
  let mockMessage: { warning: ReturnType<typeof vi.fn> };

  const dummyRoute = {} as ActivatedRouteSnapshot;
  const dummyState = {} as RouterStateSnapshot;

  beforeEach(() => {
    mockBusinessContext = {
      hasPermission: vi.fn(),
    };
    mockRouter = {
      createUrlTree: vi.fn().mockReturnValue('/dashboard'),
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
    const result = TestBed.runInInjectionContext(() =>
      guardFn(dummyRoute, dummyState)
    );

    expect(result).toBe(true);
    expect(mockMessage.warning).not.toHaveBeenCalled();
    expect(mockRouter.createUrlTree).not.toHaveBeenCalled();
  });

  it('should deny navigation, redirect to /dashboard and warn user when permission is missing', () => {
    mockBusinessContext.hasPermission.mockReturnValue(false);

    const guardFn = permissionGuard('view_financial_audit');
    const result = TestBed.runInInjectionContext(() =>
      guardFn(dummyRoute, dummyState)
    );


    expect(result).toBe('/dashboard');
    expect(mockRouter.createUrlTree).toHaveBeenCalledWith(['/dashboard']);
    expect(mockMessage.warning).toHaveBeenCalledWith('No tienes acceso a esta sección.');
  });
});
