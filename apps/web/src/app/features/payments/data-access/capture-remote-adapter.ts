import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  EvidenceCaptureSource,
  EvidenceFinalizeRequest,
  EvidenceUploadIntentResponse,
  PaymentEvidenceRead,
  PaymentMethod,
  PaymentRead,
} from './payments-http.models';
import { PaymentsApiService } from './payments-api.service';

export interface StandaloneCaptureCreateRequest {
  readonly client_capture_id: string;
  readonly method: PaymentMethod;
  readonly amount: string; // Exact decimal string
  readonly currency: string;
  readonly occurred_at?: string | null;
}

export function normalizeOccurredAtForApi(\n  value?: string | null,\n  fallbackIso: string = new Date().toISOString()\n): string {\n  const trimmed = value?.trim();\n  if (!trimmed) {\n    return fallbackIso;\n  }\n\n  // Already timezone-aware: normalize to one canonical ISO representation.\n  if (/(?:Z|[+-]\\d{2}:\\d{2})$/i.test(trimmed)) {\n    const aware = new Date(trimmed);\n    if (!Number.isNaN(aware.getTime())) {\n      return aware.toISOString();\n    }\n  }\n\n  // OCR deliberately returns human/local timestamps such as\n  // \"2026-09-14 15:30\" or \"2026-09-14 11:42 am\". The API contract\n  // requires an aware datetime, so interpret these as device-local time before\n  // crossing the HTTP boundary.\n  const localMatch = /^(\\d{4})-(\\d{2})-(\\d{2})(?:[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)?)?$/i.exec(trimmed);\n  if (localMatch) {\n    const year = Number(localMatch[1]);\n    const month = Number(localMatch[2]);\n    const day = Number(localMatch[3]);\n    let hour = Number(localMatch[4] ?? 0);\n    const minute = Number(localMatch[5] ?? 0);\n    const second = Number(localMatch[6] ?? 0);\n    const meridiem = (localMatch[7] ?? '').toLowerCase().replace(/\\./g, '');\n\n    if (meridiem === 'pm' && hour < 12) hour += 12;\n    if (meridiem === 'am' && hour === 12) hour = 0;\n\n    const local = new Date(year, month - 1, day, hour, minute, second, 0);\n    const isExactLocalDate =\n      local.getFullYear() === year &&\n      local.getMonth() === month - 1 &&\n      local.getDate() === day &&\n      local.getHours() === hour &&\n      local.getMinutes() === minute &&\n      local.getSeconds() === second;\n\n    if (isExactLocalDate) {\n      return local.toISOString();\n    }\n  }\n\n  const parsed = new Date(trimmed);\n  if (!Number.isNaN(parsed.getTime())) {\n    return parsed.toISOString();\n  }\n\n  return fallbackIso;\n}\n\nexport abstract class CaptureRemoteAdapter {
  abstract recordStandaloneCapture(
    payload: StandaloneCaptureCreateRequest,
    idempotencyKey: string
  ): Promise<PaymentRead>;

  abstract requestUploadIntent(
    paymentId: string,
    mimeType: string,
    sizeBytes: number,
    captureSource: EvidenceCaptureSource
  ): Promise<EvidenceUploadIntentResponse>;

  abstract uploadToPresignedUrl(
    uploadUrl: string,
    file: Blob,
    mimeType: string,
    uploadFields?: Record<string, string>,
    requiredHeaders?: Record<string, string>
  ): Promise<void>;

  abstract finalizeEvidence(
    paymentId: string,
    payload: EvidenceFinalizeRequest,
    idempotencyKey: string
  ): Promise<PaymentEvidenceRead>;
}

@Injectable({
  providedIn: 'root',
})
export class HttpCaptureRemoteAdapter extends CaptureRemoteAdapter {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);
  private readonly paymentsApi = inject(PaymentsApiService);

  override async recordStandaloneCapture(
    payload: StandaloneCaptureCreateRequest,
    idempotencyKey: string
  ): Promise<PaymentRead> {
    const url = `${this.config.apiBaseUrl}/payments/quick-capture`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });

    return firstValueFrom(
      this.http.post<PaymentRead>(
        url,
        {
          client_capture_id: payload.client_capture_id,
          method: payload.method,
          amount: payload.amount,
          currency: payload.currency,
          occurred_at: normalizeOccurredAtForApi(payload.occurred_at),
        },
        { headers }
      )
    );
  }

  override async requestUploadIntent(
    paymentId: string,
    mimeType: string,
    sizeBytes: number,
    captureSource: EvidenceCaptureSource
  ): Promise<EvidenceUploadIntentResponse> {
    return firstValueFrom(
      this.paymentsApi.requestUploadIntent(paymentId, {
        mime_type: mimeType,
        size_bytes: sizeBytes,
        capture_source: captureSource,
      })
    );
  }

  override async uploadToPresignedUrl(
    uploadUrl: string,
    file: Blob,
    mimeType: string,
    uploadFields?: Record<string, string>,
    requiredHeaders?: Record<string, string>
  ): Promise<void> {
    return firstValueFrom(
      this.paymentsApi.uploadToPresignedUrl(
        uploadUrl,
        file,
        mimeType,
        uploadFields,
        requiredHeaders
      )
    );
  }

  override async finalizeEvidence(
    paymentId: string,
    payload: EvidenceFinalizeRequest,
    idempotencyKey: string
  ): Promise<PaymentEvidenceRead> {
    return firstValueFrom(
      this.paymentsApi.finalizeEvidence(paymentId, payload, idempotencyKey)
    );
  }
}
