import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  CashPaymentCreateRequest,
  CashPaymentRead,
  EvidenceExtractionRead,
  EvidenceFinalizeRequest,
  EvidenceReviewCreateRequest,
  EvidenceReviewRead,
  EvidenceUploadIntentRequest,
  EvidenceUploadIntentResponse,
  EvidenceViewIntentResponse,
  PaymentCreateRequest,
  PaymentDuplicateCandidateRead,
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

  getPayment(paymentId: string): Observable<PaymentRead> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}`;
    return this.http.get<PaymentRead>(url);
  }

  listPayments(limit = 100, offset = 0): Observable<readonly PaymentRead[]> {
    const url = `${this.config.apiBaseUrl}/payments?limit=${limit}&offset=${offset}`;
    return this.http.get<readonly PaymentRead[]>(url);
  }

  listDuplicateCandidates(paymentId: string): Observable<PaymentDuplicateCandidateRead[]> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/duplicate-candidates`;
    return this.http.get<PaymentDuplicateCandidateRead[]>(url);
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
    uploadFields?: Record<string, string>,
    requiredHeaders?: Record<string, string>
  ): Observable<void> {
    if (uploadFields && Object.keys(uploadFields).length > 0) {
      const formData = new FormData();
      for (const [key, value] of Object.entries(uploadFields)) {
        formData.append(key, value);
      }
      formData.append('file', file);
      return this.http.post<void>(uploadUrl, formData);
    }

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

  listEvidence(paymentId: string): Observable<PaymentEvidenceRead[]> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence`;
    return this.http.get<PaymentEvidenceRead[]>(url);
  }

  getEvidenceExtraction(
    paymentId: string,
    evidenceId: string
  ): Observable<EvidenceExtractionRead> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence/${evidenceId}/extraction`;
    return this.http.get<EvidenceExtractionRead>(url);
  }

  createEvidenceViewIntent(
    paymentId: string,
    evidenceId: string
  ): Observable<EvidenceViewIntentResponse> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence/${evidenceId}/view-intent`;
    return this.http.post<EvidenceViewIntentResponse>(url, {});
  }

  listEvidenceReviews(
    paymentId: string,
    evidenceId: string
  ): Observable<EvidenceReviewRead[]> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence/${evidenceId}/reviews`;
    return this.http.get<EvidenceReviewRead[]>(url);
  }

  submitEvidenceReview(
    paymentId: string,
    evidenceId: string,
    payload: EvidenceReviewCreateRequest,
    idempotencyKey: string
  ): Observable<EvidenceReviewRead> {
    const url = `${this.config.apiBaseUrl}/payments/${paymentId}/evidence/${evidenceId}/reviews`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });
    return this.http.post<EvidenceReviewRead>(url, payload, { headers });
  }
}

