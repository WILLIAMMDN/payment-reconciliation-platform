import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  BusinessBrandingResponseDto,
  BusinessBrandingUpdateRequestDto,
  LogoFinalizeRequestDto,
  LogoUploadIntentRequestDto,
  LogoUploadIntentResponseDto,
} from './business-branding-http.models';

/**
 * Data access service for the business's self-defined visual identity.
 * Tenant is resolved from the X-Business-Id header (businessContextInterceptor).
 */
@Injectable({
  providedIn: 'root',
})
export class BusinessBrandingApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  private get baseUrl(): string {
    return `${this.config.apiBaseUrl}/business-branding`;
  }

  /** GET /api/v1/business-branding — any active member may read it. */
  getBranding(): Observable<BusinessBrandingResponseDto> {
    return this.http.get<BusinessBrandingResponseDto>(this.baseUrl);
  }

  /** PATCH /api/v1/business-branding — requires manage_business_settings. */
  updateBranding(
    payload: BusinessBrandingUpdateRequestDto
  ): Observable<BusinessBrandingResponseDto> {
    return this.http.patch<BusinessBrandingResponseDto>(this.baseUrl, payload);
  }

  /** POST /api/v1/business-branding/logo/upload-intent */
  requestLogoUploadIntent(
    payload: LogoUploadIntentRequestDto
  ): Observable<LogoUploadIntentResponseDto> {
    return this.http.post<LogoUploadIntentResponseDto>(
      `${this.baseUrl}/logo/upload-intent`,
      payload
    );
  }

  /** Direct PUT to the presigned object storage URL. Never touches our API. */
  uploadLogoToPresignedUrl(
    uploadUrl: string,
    file: Blob,
    mimeType: string,
    requiredHeaders: Record<string, string>
  ): Observable<void> {
    let headers = new HttpHeaders({ 'Content-Type': mimeType });
    for (const [key, value] of Object.entries(requiredHeaders)) {
      headers = headers.set(key, value);
    }
    return this.http.put<void>(uploadUrl, file, { headers });
  }

  /** POST /api/v1/business-branding/logo — verifies and persists the uploaded logo. */
  finalizeLogo(payload: LogoFinalizeRequestDto): Observable<BusinessBrandingResponseDto> {
    return this.http.post<BusinessBrandingResponseDto>(`${this.baseUrl}/logo`, payload);
  }
}
