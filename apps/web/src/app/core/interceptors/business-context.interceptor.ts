import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { APP_CONFIG } from '../config/app-config.token';

export const businessContextInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(APP_CONFIG);

  // Check if request targets our internal API
  const isApiRequest =
    req.url.startsWith(config.apiBaseUrl) ||
    req.url.includes('/api/v1/') ||
    req.url.startsWith('/api/');

  if (isApiRequest && config.environment === 'development' && config.devContext) {
    const headersToAdd: Record<string, string> = {};

    // Only inject default dev header if not already provided by the caller
    if (!req.headers.has('X-Business-Id') && config.devContext.defaultBusinessId) {
      headersToAdd['X-Business-Id'] = config.devContext.defaultBusinessId;
    }

    if (!req.headers.has('X-Development-User-Id') && config.devContext.defaultUserId) {
      headersToAdd['X-Development-User-Id'] = config.devContext.defaultUserId;
    }

    if (Object.keys(headersToAdd).length > 0) {
      const cloned = req.clone({
        setHeaders: headersToAdd,
      });
      return next(cloned);
    }
  }

  return next(req);
};
