import { inject } from '@angular/core';
import { CanActivateFn, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { filter, map, take } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import { AuthSessionService } from '../auth/auth-session.service';

/**
 * Protects product routes behind Supabase Auth in staging/production
 * (AUTH-002). Development keeps its current, login-free flow untouched:
 * the guard passes through unconditionally so the deterministic
 * `X-Development-User-Id` header flow is preserved exactly as before.
 *
 * Backend authorization remains authoritative regardless of this guard —
 * this only decides route-level UX, never tenant/RBAC permissions.
 */
export const authGuard: CanActivateFn = (_route, state: RouterStateSnapshot) => {
  const config = inject(APP_CONFIG);
  if (config.environment === 'development') {
    return true;
  }

  const auth = inject(AuthSessionService);
  const router = inject(Router);

  const evaluateAccess = (): boolean | UrlTree => {
    if (auth.isAuthenticated()) {
      return true;
    }
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  };

  if (auth.status() !== 'loading') {
    return evaluateAccess();
  }

  // Cold start: kick off session restore, then decide once it settles.
  auth.ensureInitialized().subscribe({ error: () => {} });

  return auth.status$.pipe(
    filter((status) => status !== 'loading'),
    take(1),
    map(() => evaluateAccess())
  );
};
