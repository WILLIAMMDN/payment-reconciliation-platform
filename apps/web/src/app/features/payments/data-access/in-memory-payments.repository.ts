import { Injectable, Signal, inject } from '@angular/core';
import { PaymentsRepository } from './payments.repository';
import { Payment } from '../domain/payment.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { parseExactMoneyToBigInt } from '../../../shared/domain/money';
import {
  EvidenceCaptureSource,
  EvidenceFinalizeRequest,
  EvidenceUploadIntentResponse,
  PaymentEvidenceRead,
  PaymentMethod,
} from './payments-http.models';

@Injectable({
  providedIn: 'root',
})
export class InMemoryPaymentsRepository extends PaymentsRepository {
  private readonly store = inject(InMemorySessionStore);

  override getPayments(): Signal<readonly Payment[]> {
    return this.store.payments;
  }

  override async recordPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    method: PaymentMethod,
    idempotencyKey?: string
  ): Promise<Payment> {
    void idempotencyKey;
    const payment: Payment = {
      id: `pay-${Date.now()}`,
      saleId,
      saleNumber,
      amount,
      amountString: amount,
      amountMinor: Number(parseExactMoneyToBigInt(amount)),
      currency,
      method,
      status: 'RECORDED',
      createdAt: new Date().toISOString(),
      reference: method === 'CASH' ? 'Pago en efectivo registrado' : 'Pago digital registrado',
    };

    this.store.payments.update((prev) => [payment, ...prev]);
    return payment;
  }

  override async recordCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    idempotencyKey?: string
  ): Promise<Payment> {
    return this.recordPayment(saleId, saleNumber, amount, currency, 'CASH', idempotencyKey);
  }

  override async requestUploadIntent(
    paymentId: string,
    mimeType: string,
    sizeBytes: number,
    captureSource: EvidenceCaptureSource
  ): Promise<EvidenceUploadIntentResponse> {
    void mimeType;
    void sizeBytes;
    void captureSource;
    return {
      storage_key: `business/test-business/evidence/${paymentId}-mock.jpg`,
      upload_url: `http://localhost:9000/mock-upload/${paymentId}`,
      expires_at: new Date(Date.now() + 900000).toISOString(),
    };
  }

  override async uploadToPresignedUrl(
    uploadUrl: string,
    file: Blob,
    mimeType: string,
    uploadFields?: Record<string, string>,
    requiredHeaders?: Record<string, string>
  ): Promise<void> {
    void uploadUrl;
    void file;
    void mimeType;
    void uploadFields;
    void requiredHeaders;
    // In-memory mock succeeds immediately
    return Promise.resolve();
  }

  override async finalizeEvidence(
    paymentId: string,
    payload: EvidenceFinalizeRequest,
    idempotencyKey?: string
  ): Promise<PaymentEvidenceRead> {
    void idempotencyKey;
    return {
      id: `evi-${Date.now()}`,
      business_id: 'test-business',
      payment_id: paymentId,
      storage_key: payload.storage_key,
      sha256: payload.sha256,
      mime_type: payload.mime_type,
      size_bytes: payload.size_bytes,
      evidence_type: 'PAYMENT_RECEIPT',
      capture_source: payload.capture_source,
      status: 'UPLOADED',
      captured_at: payload.captured_at,
      created_at: new Date().toISOString(),
    };
  }
}

