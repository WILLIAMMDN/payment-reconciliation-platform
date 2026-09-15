import { Injectable, Signal, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { PaymentsRepository } from './payments.repository';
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
import { PaymentsApiService } from './payments-api.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import {
  OperationalFeedService,
  OperationalFeedSnapshot,
} from '../../../core/operations/operational-feed.service';
import { ResidentRead, ResidentReadOptions } from '../../../core/cache/resident-resource';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';
import { CashRepository } from '../../cash/data-access/cash.repository';

@Injectable({
  providedIn: 'root',
})
export class HttpPaymentsRepository extends PaymentsRepository {
  private readonly paymentsApi = inject(PaymentsApiService);
  private readonly store = inject(InMemorySessionStore);
  private readonly cashRepo = inject(CashRepository);
  private readonly feed = inject(OperationalFeedService);

  /** Feed version already projected into `store.payments`. */
  private projectedVersion = -1;

  override getPayments(): Signal<readonly Payment[]> {
    return this.store.payments;
  }

  override ensurePaymentsLoaded(
    options: ResidentReadOptions = {}
  ): ResidentRead<readonly Payment[]> {
    const read = this.feed.read(options);

    if (read.servedFromCache) {
      // Resident snapshot is renderable right now.
      this.project(this.feed.current());
    }

    return {
      freshness: read.freshness,
      servedFromCache: read.servedFromCache,
      revalidating: read.revalidating,
      settled: read.settled.then((snapshot) =>
        snapshot === null ? null : this.project(snapshot)
      ),
    };
  }

  override async loadPayments(): Promise<readonly Payment[]> {
    return this.project(await this.feed.load());
  }

  /**
   * Project a raw server snapshot into the resident `Payment` list.
   * Re-projection is skipped when the snapshot has not changed.
   */
  private project(snapshot: OperationalFeedSnapshot): readonly Payment[] {
    if (this.projectedVersion === snapshot.version) {
      return this.store.payments();
    }

    const saleNumbersById = new Map<string, string>();
    for (const sale of snapshot.sales) {
      if (sale.id && sale.sale_number) {
        saleNumbersById.set(sale.id, sale.sale_number);
      }
    }

    const payments: Payment[] = snapshot.payments.map((read) => ({
      id: read.id,
      amount: read.amount,
      amountString: read.amount,
      currency: read.currency,
      method: read.method as PaymentMethod,
      status: 'RECORDED',
      createdAt: read.created_at,
      occurredAt: read.occurred_at,
      shiftId: read.shift_id,
      createdByUserId: read.created_by_user_id,
      duplicateStatus: read.duplicate_status,
      saleId: read.allocation?.sale_id,
      saleNumber: read.allocation?.sale_id
        ? saleNumbersById.get(read.allocation.sale_id)
        : undefined,
    }));

    this.projectedVersion = snapshot.version;
    this.store.payments.set(payments);
    return payments;
  }

  override async getPaymentById(paymentId: string): Promise<PaymentRead> {
    return firstValueFrom(this.paymentsApi.getPayment(paymentId));
  }

  override async listDuplicateCandidates(
    paymentId: string
  ): Promise<readonly PaymentDuplicateCandidateRead[]> {
    return firstValueFrom(this.paymentsApi.listDuplicateCandidates(paymentId));
  }

  override async recordPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    method: PaymentMethod,
    idempotencyKey?: string
  ): Promise<Payment> {
    const key = idempotencyKey || generateIdempotencyKey();

    const paymentRead = await firstValueFrom(
      this.paymentsApi.recordPayment(
        {
          sale_id: saleId,
          method,
          amount,
          currency,
        },
        key
      )
    );

    const payment: Payment = {
      id: paymentRead.id,
      saleId: paymentRead.allocation?.sale_id,
      saleNumber,
      amount: paymentRead.amount,
      amountString: paymentRead.amount,
      currency: paymentRead.currency,
      method,
      status: 'RECORDED',
      createdAt: paymentRead.created_at,
      reference: method === 'CASH' ? 'Pago en efectivo registrado' : 'Pago digital registrado',
    };

    // Prepend to the resident list so the payment shows immediately, and mark
    // the shared feed stale so the next read revalidates against the server.
    this.store.payments.update((prev) => [payment, ...prev]);
    this.feed.markStale();

    // Only cash impacts physical drawer position
    if (method === 'CASH') {
      try {
        await this.cashRepo.refreshCashPosition();
      } catch {
        // Non-blocking
      }
    }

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
      this.paymentsApi.uploadToPresignedUrl(uploadUrl, file, mimeType, uploadFields, requiredHeaders)
    );
  }

  override async finalizeEvidence(
    paymentId: string,
    payload: EvidenceFinalizeRequest,
    idempotencyKey?: string
  ): Promise<PaymentEvidenceRead> {
    const key = idempotencyKey || generateIdempotencyKey();
    return firstValueFrom(this.paymentsApi.finalizeEvidence(paymentId, payload, key));
  }

  override async listEvidence(paymentId: string): Promise<readonly PaymentEvidenceRead[]> {
    return firstValueFrom(this.paymentsApi.listEvidence(paymentId));
  }

  override async getEvidenceExtraction(
    paymentId: string,
    evidenceId: string
  ): Promise<EvidenceExtractionRead> {
    return firstValueFrom(this.paymentsApi.getEvidenceExtraction(paymentId, evidenceId));
  }

  override async createEvidenceViewIntent(
    paymentId: string,
    evidenceId: string
  ): Promise<EvidenceViewIntentResponse> {
    return firstValueFrom(this.paymentsApi.createEvidenceViewIntent(paymentId, evidenceId));
  }

  override async listEvidenceReviews(
    paymentId: string,
    evidenceId: string
  ): Promise<readonly EvidenceReviewRead[]> {
    return firstValueFrom(this.paymentsApi.listEvidenceReviews(paymentId, evidenceId));
  }

  override async submitEvidenceReview(
    paymentId: string,
    evidenceId: string,
    payload: EvidenceReviewCreateRequest,
    idempotencyKey?: string
  ): Promise<EvidenceReviewRead> {
    const key = idempotencyKey || generateIdempotencyKey();
    return firstValueFrom(this.paymentsApi.submitEvidenceReview(paymentId, evidenceId, payload, key));
  }
}
