import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { NzMessageService } from 'ng-zorro-antd/message';
import { filter, map, of, take } from 'rxjs';

import { BusinessContextService } from '../business/business-context.service';
import { Permission } from '../business/current-business.model';

/**
 * Route UX Guard enforcing canonical capabilities before rendering protected screens.
 * Bootstrap-aware: waits for active business context to finish loading before evaluating permissions.
 * Redirects unauthorized attempts to a safe route and displays friendly notice.
 * (Backend authorization remains authoritative).
 */
export function permissionGuard(requiredPermission: Permission): CanActivateFn {
  return permissionsGuard(requiredPermission);
}

/** Require every effective capability declared by a route. */
export function permissionsGuard(...requiredPermissions: readonly Permission[]): CanActivateFn {
  return () => {
    const businessContext = inject(BusinessContextService);
    const router = inject(Router);
    const message = inject(NzMessageService);

    const evaluateAccess = (): boolean | UrlTree => {
      if (requiredPermissions.every((permission) => businessContext.hasPermission(permission))) {
        return true;
      }

      message.warning('No tienes acceso a esta sección.');
      return router.createUrlTree(['/dashboard']);
    };

    const currentStatus =
      typeof businessContext.bootstrapStatus === 'function'
        ? businessContext.bootstrapStatus()
        : 'ready';

    if (currentStatus !== 'loading') {
      if (currentStatus === 'ready') {
        return evaluateAccess();
      }
      return router.createUrlTree(['/dashboard']);
    }

    // Status is 'loading': ensure bootstrap has been kicked off
    if (typeof businessContext.ensureBootstrapped === 'function') {
      businessContext.ensureBootstrapped().subscribe({
        error: () => {},
      });
    }

    const status$ = businessContext.bootstrapStatus$ ?? of(currentStatus);

    return status$.pipe(
      filter((status) => status !== 'loading'),
      take(1),
      map((status) => {
        if (status === 'ready') {
          return evaluateAccess();
        }
        return router.createUrlTree(['/dashboard']);
      }),
    );
  };
}
