import { Injectable, Signal, inject } from '@angular/core';
import { ResidentRead } from '../../../core/cache/resident-resource';
import { PaymentsRepository } from './payments.repository';
import { Payment } from '../domain/payment.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { parseExactMoneyToBigInt } from '../../../shared/domain/money';
import {
  EffectiveEvidenceFieldRead,
  EffectiveEvidenceFieldsRead,
  EvidenceCaptureSource,
  EvidenceExtractionRead,
  EvidenceFinalizeRequest,
  EvidenceReviewCorrections,
  EvidenceReviewCreateRequest,
  EvidenceReviewRead,
  EvidenceStatus,
  EvidenceUploadIntentResponse,
  EvidenceViewIntentResponse,
  PaymentDuplicateCandidateRead,
  PaymentEvidenceRead,
  PaymentMethod,
  PaymentRead,
} from './payments-http.models';

@Injectable({
  providedIn: 'root',
})
export class InMemoryPaymentsRepository extends PaymentsRepository {
  private readonly store = inject(InMemorySessionStore);
  private readonly evidenceByPaymentId = new Map<string, PaymentEvidenceRead[]>();
  private readonly extractionsByEvidenceId = new Map<string, EvidenceExtractionRead>();
  private readonly reviewsByEvidenceId = new Map<string, EvidenceReviewRead[]>();

  override getPayments(): Signal<readonly Payment[]> {
    return this.store.payments;
  }

  override ensurePaymentsLoaded(): ResidentRead<readonly Payment[]> {
    // Seeded in memory: always resident, never a network read.
    return {
      freshness: 'fresh',
      servedFromCache: true,
      revalidating: false,
      settled: Promise.resolve(null),
    };
  }

  override async loadPayments(): Promise<readonly Payment[]> {
    return this.store.payments();
  }

  override async getPaymentById(paymentId: string): Promise<PaymentRead> {
    const p = this.store.payments().find((x) => x.id === paymentId);
    if (!p) throw new Error('Pago no encontrado');
    return {
      id: p.id,
      business_id: '00000000-0000-0000-0000-000000000001',
      shift_id: '00000000-0000-0000-0000-000000000002',
      created_by_user_id: '00000000-0000-0000-0000-000000000003',
      method: p.method,
      amount: p.amountString || p.amount,
      currency: p.currency,
      verification_status: 'RECORDED',
      duplicate_status: 'NONE',
      occurred_at: p.createdAt,
      created_at: p.createdAt,
      allocation: {
        payment_id: p.id,
        sale_id: p.saleId || '',
        allocated_amount: p.amountString || p.amount,
        currency: p.currency,
      },
    };
  }

  override async listDuplicateCandidates(
    paymentId: string
  ): Promise<readonly PaymentDuplicateCandidateRead[]> {
    void paymentId;
    return [];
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
    const evidence: PaymentEvidenceRead = {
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

    const existing = this.evidenceByPaymentId.get(paymentId) ?? [];
    this.evidenceByPaymentId.set(paymentId, [...existing, evidence]);
    return evidence;
  }

  override async listEvidence(paymentId: string): Promise<readonly PaymentEvidenceRead[]> {
    return this.evidenceByPaymentId.get(paymentId) ?? [];
  }

  override async getEvidenceExtraction(
    paymentId: string,
    evidenceId: string
  ): Promise<EvidenceExtractionRead> {
    void paymentId;
    const extraction = this.extractionsByEvidenceId.get(evidenceId);
    if (!extraction) {
      throw new Error(`Extraction not found for evidence ${evidenceId}`);
    }
    return extraction;
  }

  override async createEvidenceViewIntent(
    paymentId: string,
    evidenceId: string
  ): Promise<EvidenceViewIntentResponse> {
    void paymentId;
    return {
      read_url: `http://localhost:9000/mock-evidence/${evidenceId}.jpg`,
      expires_at: new Date(Date.now() + 300000).toISOString(),
    };
  }

  override async listEvidenceReviews(
    paymentId: string,
    evidenceId: string
  ): Promise<readonly EvidenceReviewRead[]> {
    void paymentId;
    return this.reviewsByEvidenceId.get(evidenceId) ?? [];
  }

  override async submitEvidenceReview(
    paymentId: string,
    evidenceId: string,
    payload: EvidenceReviewCreateRequest,
    idempotencyKey?: string
  ): Promise<EvidenceReviewRead> {
    void idempotencyKey;
    const currentReviews = this.reviewsByEvidenceId.get(evidenceId) ?? [];
    const revision = currentReviews.length + 1;

    let previousEffective: EffectiveEvidenceFieldsRead;
    if (currentReviews.length > 0) {
      previousEffective = currentReviews[currentReviews.length - 1].effective_fields;
    } else {
      const extraction = this.extractionsByEvidenceId.get(evidenceId);
      previousEffective = {
        payment_method: {
          value: extraction?.fields.payment_method?.value ?? null,
          source: 'OCR',
          ocr_confidence: extraction?.fields.payment_method?.confidence ?? null,
        },
        amount: {
          value: extraction?.fields.amount?.value ?? null,
          source: 'OCR',
          ocr_confidence: extraction?.fields.amount?.confidence ?? null,
        },
        currency: {
          value: extraction?.fields.currency?.value ?? null,
          source: 'OCR',
          ocr_confidence: extraction?.fields.currency?.confidence ?? null,
        },
        operation_code: {
          value: extraction?.fields.operation_code?.value ?? null,
          source: 'OCR',
          ocr_confidence: extraction?.fields.operation_code?.confidence ?? null,
        },
        recipient: {
          value: extraction?.fields.recipient?.value ?? null,
          source: 'OCR',
          ocr_confidence: extraction?.fields.recipient?.confidence ?? null,
        },
        occurred_at: {
          value: extraction?.fields.occurred_at?.value ?? null,
          source: 'OCR',
          ocr_confidence: extraction?.fields.occurred_at?.confidence ?? null,
        },
      };
    }

    const applyField = (
      fieldName: keyof EvidenceReviewCorrections,
      prev: EffectiveEvidenceFieldRead
    ): EffectiveEvidenceFieldRead => {
      if (Object.prototype.hasOwnProperty.call(payload.corrections, fieldName)) {
        const corrVal = payload.corrections[fieldName];
        return {
          value: corrVal === undefined ? null : corrVal,
          source: 'HUMAN_REVIEW',
          ocr_confidence: prev.ocr_confidence,
        };
      }
      return prev;
    };

    const newEffective: EffectiveEvidenceFieldsRead = {
      payment_method: applyField('payment_method', previousEffective.payment_method),
      amount: applyField('amount', previousEffective.amount),
      currency: applyField('currency', previousEffective.currency),
      operation_code: applyField('operation_code', previousEffective.operation_code),
      recipient: applyField('recipient', previousEffective.recipient),
      occurred_at: applyField('occurred_at', previousEffective.occurred_at),
    };

    const review: EvidenceReviewRead = {
      review_id: `rev-${Date.now()}-${revision}`,
      evidence_id: evidenceId,
      extraction_id: this.extractionsByEvidenceId.get(evidenceId)?.evidence_id ?? `ext-${evidenceId}`,
      revision,
      corrections: payload.corrections,
      effective_fields: newEffective,
      reason: payload.reason,
      reviewed_by_user_id: 'mock-user-id',
      created_at: new Date().toISOString(),
    };

    this.reviewsByEvidenceId.set(evidenceId, [...currentReviews, review]);
    this.updateEvidenceStatus(paymentId, evidenceId, 'REVIEWED');

    return review;
  }

  setMockExtraction(evidenceId: string, extraction: EvidenceExtractionRead): void {
    this.extractionsByEvidenceId.set(evidenceId, extraction);
  }

  setMockReviews(evidenceId: string, reviews: EvidenceReviewRead[]): void {
    this.reviewsByEvidenceId.set(evidenceId, reviews);
  }

  updateEvidenceStatus(paymentId: string, evidenceId: string, status: EvidenceStatus): void {
    const list = this.evidenceByPaymentId.get(paymentId);
    if (list) {
      const idx = list.findIndex((e) => e.id === evidenceId);
      if (idx >= 0) {
        list[idx] = { ...list[idx], status };
      }
    }
  }

  clear(): void {
    this.evidenceByPaymentId.clear();
    this.extractionsByEvidenceId.clear();
    this.reviewsByEvidenceId.clear();
  }
}

