import { HttpRequest } from '@angular/common/http';

import { AppConfig } from '../config/app-config.token';

/**
 * True when `req` targets our own configured API (relative `apiBaseUrl` or
 * `/api/*`), as opposed to an external destination such as a MinIO/S3
 * presigned URL. Shared by interceptors that must never leak tenant or
 * identity headers (`X-Business-Id`, `Authorization`, dev headers) to
 * third-party origins.
 */
export function isInternalApiRequest(
  req: HttpRequest<unknown>,
  config: Pick<AppConfig, 'apiBaseUrl'>
): boolean {
  const isFullUrl = req.url.startsWith('http://') || req.url.startsWith('https://');
  return (
    (!isFullUrl && (req.url.startsWith(config.apiBaseUrl) || req.url.startsWith('/api/'))) ||
    (isFullUrl && req.url.startsWith(config.apiBaseUrl))
  );
}
