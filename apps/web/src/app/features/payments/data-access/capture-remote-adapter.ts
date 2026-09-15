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
          occurred_at: payload.occurred_at || new Date().toISOString(),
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
