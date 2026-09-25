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
  readonly captured_at?: string;
}

export function normalizeOccurredAtForApi(
  value?: string | null,
  fallbackIso: string = new Date().toISOString()
): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    return fallbackIso;
  }

  // Already timezone-aware: normalize to one canonical ISO representation.
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
    const aware = new Date(trimmed);
    if (!Number.isNaN(aware.getTime())) {
      return aware.toISOString();
    }
  }

  // A date without a time is insufficient to invent an exact financial
  // timestamp. Preserve the durable capture instant instead.
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return fallbackIso;
  }

  // Receipt OCR returns human/local timestamps such as
  // "2026-09-14 15:30" or "2026-09-14 11:42 am". The API requires an
  // aware datetime, so interpret these as device-local time before sync.
  const localMatch =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?)?$/i.exec(
      trimmed
    );

  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    let hour = Number(localMatch[4] ?? 0);
    const minute = Number(localMatch[5] ?? 0);
    const second = Number(localMatch[6] ?? 0);
    const meridiem = (localMatch[7] ?? '').toLowerCase().replace(/\./g, '');

    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;

    const local = new Date(year, month - 1, day, hour, minute, second, 0);
    const isExactLocalDate =
      local.getFullYear() === year &&
      local.getMonth() === month - 1 &&
      local.getDate() === day &&
      local.getHours() === hour &&
      local.getMinutes() === minute &&
      local.getSeconds() === second;

    if (isExactLocalDate) {
      return local.toISOString();
    }
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }

  return fallbackIso;
}

export abstract class CaptureRemoteAdapter {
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
          occurred_at: normalizeOccurredAtForApi(
            payload.occurred_at,
            payload.captured_at || new Date().toISOString()
          ),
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
