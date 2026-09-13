import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import { AuthSessionService } from '../auth/auth-session.service';
import { isInternalApiRequest } from '../http/internal-api.util';

/**
 * Attaches `Authorization: Bearer <Supabase access token>` to requests
 * targeting our own configured API origin — and only those (AUTH-002).
 * Never leaks the token to external destinations such as MinIO/S3 presigned
 * uploads.
 *
 * In development there is no Supabase session (`AuthSessionService` reports
 * permanently unauthenticated when Supabase is unconfigured), so this
 * interceptor is a no-op there and the existing X-Development-User-Id flow
 * is unaffected.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(APP_CONFIG);
  const auth = inject(AuthSessionService);

  if (!isInternalApiRequest(req, config)) {
    return next(req);
  }

  const token = auth.getAccessToken();
  const authorizedReq =
    token && !req.headers.has('Authorization')
      ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
      : req;

  return next(authorizedReq).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401 && config.environment !== 'development') {
        // Backend rejected the token (expired/invalid). Backend authorization
        // remains authoritative; this only clears the stale local session and
        // routes the user back to login via AuthSessionService's SIGNED_OUT handling.
        auth.signOut().subscribe();
      }
      return throwError(() => err);
    })
  );
};
