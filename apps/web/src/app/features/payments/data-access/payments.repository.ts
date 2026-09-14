import { Signal } from '@angular/core';
import { ResidentRead, ResidentReadOptions } from '../../../core/cache/resident-resource';
import { Payment } from '../domain/payment.model';
import {
  EvidenceCaptureSource,
  EvidenceExtractionRead,
  EvidenceFinalizeRequest,
  EvidenceReviewCreateRequest,
  EvidenceReviewRead,
  EvidenceUploadIntentResponse,
  EvidenceViewIntentResponse,
  PaymentDuplicateCandidateRead,
  PaymentEvidenceRead,
  PaymentMethod,
  PaymentRead,
} from './payments-http.models';

/**
 * Abstract repository port for Payments and Evidence.
 */
export abstract class PaymentsRepository {
  abstract getPayments(): Signal<readonly Payment[]>;

  /**
   * Stale-while-revalidate read. Resident payments for the active business are
   * rendered immediately; the server is consulted only when the resident copy
   * is missing or stale.
   */
  abstract ensurePaymentsLoaded(
    options?: ResidentReadOptions
  ): ResidentRead<readonly Payment[]>;

  /** Unconditional refresh from the server (explicit user action). */
  abstract loadPayments(): Promise<readonly Payment[]>;

  abstract getPaymentById(paymentId: string): Promise<PaymentRead>;

  abstract listDuplicateCandidates(
    paymentId: string
  ): Promise<readonly PaymentDuplicateCandidateRead[]>;

  abstract recordPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    method: PaymentMethod,
    idempotencyKey?: string
  ): Promise<Payment>;

  abstract recordCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    idempotencyKey?: string
  ): Promise<Payment>;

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
    idempotencyKey?: string
  ): Promise<PaymentEvidenceRead>;

  abstract listEvidence(paymentId: string): Promise<readonly PaymentEvidenceRead[]>;

  abstract getEvidenceExtraction(
    paymentId: string,
    evidenceId: string
  ): Promise<EvidenceExtractionRead>;

  abstract createEvidenceViewIntent(
    paymentId: string,
    evidenceId: string
  ): Promise<EvidenceViewIntentResponse>;

  abstract listEvidenceReviews(
    paymentId: string,
    evidenceId: string
  ): Promise<readonly EvidenceReviewRead[]>;

  abstract submitEvidenceReview(
    paymentId: string,
    evidenceId: string,
    payload: EvidenceReviewCreateRequest,
    idempotencyKey?: string
  ): Promise<EvidenceReviewRead>;
}

