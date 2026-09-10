import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  CashPaymentCreateRequest,
  CashPaymentRead,
  EvidenceFinalizeRequest,
  EvidenceUploadIntentRequest,
  EvidenceUploadIntentResponse,
  PaymentCreateRequest,
  PaymentEvidenceRead,
  PaymentRead,
} from './payments-http.models';

@Injectable({
  providedIn: 'root',
})
export class PaymentsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  recordPayment(
    payload: PaymentCreateRequest,
    idempotencyKey: string
  ): Observable<PaymentRead> {
    const url = `${this.config.apiBaseUrl}/payments`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });

    return this.http.post<PaymentRead>(url, payload, { headers });
  }

  recordCashPayment(
    payload: CashPaymentCreateRequest,
    idempotencyKey: string
  ): Observable<CashPaymentRead> {
    return this.recordPayment(payload, idempotencyKey);
  }

  requestUploadIntent(
    paymentId: string,
    payload: EvidenceUploadIntentRequest
  ): Observable<EvidenceUploadIntentResponse> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence/upload-intent`;
    return this.http.post<EvidenceUploadIntentResponse>(url, payload);
  }

  uploadToPresignedUrl(
    uploadUrl: string,
    file: Blob,
    mimeType: string,
    requiredHeaders?: Record<string, string>
  ): Observable<void> {
    let headers = new HttpHeaders({
      'Content-Type': mimeType,
    });
    if (requiredHeaders) {
      for (const [key, value] of Object.entries(requiredHeaders)) {
        headers = headers.set(key, value);
      }
    }
    return this.http.put<void>(uploadUrl, file, { headers });
  }

  finalizeEvidence(
    paymentId: string,
    payload: EvidenceFinalizeRequest,
    idempotencyKey: string
  ): Observable<PaymentEvidenceRead> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });
    return this.http.post<PaymentEvidenceRead>(url, payload, { headers });
  }
}

