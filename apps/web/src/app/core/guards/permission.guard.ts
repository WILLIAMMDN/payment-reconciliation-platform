import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { NzMessageService } from 'ng-zorro-antd/message';

import { BusinessContextService } from '../business/business-context.service';
import { Permission } from '../business/current-business.model';

/**
 * Route UX Guard enforcing canonical capabilities before rendering protected screens.
 * Redirects unauthorized attempts to a safe route and displays friendly notice.
 * (Backend authorization remains authoritative).
 */
export function permissionGuard(requiredPermission: Permission): CanActivateFn {
  return () => {
    const businessContext = inject(BusinessContextService);
    const router = inject(Router);
    const message = inject(NzMessageService);

    if (businessContext.hasPermission(requiredPermission)) {
      return true;
    }

    message.warning('No tienes acceso a esta sección.');
    return router.createUrlTree(['/dashboard']);
  };
}
