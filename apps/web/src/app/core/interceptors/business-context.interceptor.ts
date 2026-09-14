import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { APP_CONFIG } from '../config/app-config.token';
import { ActiveBusinessState } from '../business/active-business-state.service';
import { isInternalApiRequest } from '../http/internal-api.util';

/**
 * Tenant-scoping HTTP interceptor.
 * - Injects X-Business-Id for active tenant requests.
 * - Exempts bootstrap endpoints (POST /businesses, GET /businesses).
 * - Excludes external third-party/storage destinations (e.g. MinIO/S3).
 * - Injects X-Development-User-Id in development environment.
 */
export const businessContextInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(APP_CONFIG);
  const activeBusinessState = inject(ActiveBusinessState);

  // External URLs (e.g. MinIO / S3 presigned PUT uploads) must never receive tenant headers
  if (!isInternalApiRequest(req, config)) {
    return next(req);
  }

  // Bootstrap endpoints & public invitation endpoints that must NOT receive X-Business-Id:
  // - POST /api/v1/businesses
  // - GET  /api/v1/businesses
  // - GET /api/v1/invitations/:token
  // - POST /api/v1/invitations/:token/accept
  // (GET /api/v1/businesses/current requires X-Business-Id)
  // Authenticated team endpoints (/api/v1/team/invitations, .../revoke) are tenant-scoped
  // and must always retain X-Business-Id — only the top-level public /invitations/:token
  // routes are exempt.
  const isBusinessesCollection =
    req.url.endsWith('/businesses') || req.url.endsWith('/businesses/');
  const isTeamInvitationEndpoint = req.url.includes('/team/invitations');
  const isPublicInvitation = !isTeamInvitationEndpoint && req.url.includes('/invitations/');
  const isTenantAgnosticEndpoint =
    (isBusinessesCollection && (req.method === 'GET' || req.method === 'POST')) ||
    isPublicInvitation;

  const headersToAdd: Record<string, string> = {};

  if (!isTenantAgnosticEndpoint && !req.headers.has('X-Business-Id')) {
    const activeBusinessId = activeBusinessState.activeBusinessId();
    if (activeBusinessId) {
      headersToAdd['X-Business-Id'] = activeBusinessId;
    } else if (config.environment === 'development' && config.devContext?.defaultBusinessId) {
      headersToAdd['X-Business-Id'] = config.devContext.defaultBusinessId;
    }
  }

  if (config.environment === 'development' && config.devContext?.defaultUserId) {
    if (!req.headers.has('X-Development-User-Id')) {
      headersToAdd['X-Development-User-Id'] = config.devContext.defaultUserId;
    }
  }

  if (Object.keys(headersToAdd).length > 0) {
    const cloned = req.clone({
      setHeaders: headersToAdd,
    });
    return next(cloned);
  }

  return next(req);
};
