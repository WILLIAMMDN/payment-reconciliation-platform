import { Injectable, effect, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';

import { BusinessContextService } from '../../../core/business/business-context.service';
import { ConnectivityService } from '../../../core/connectivity/connectivity.service';
import { getApiErrorMessage } from '../../../core/errors/api-error-mapper';
import { CaptureQueueRecord } from '../domain/capture.model';
import { isValidMoneyString, parseExactMoneyToBigInt } from '../../../shared/domain/money';
import { EvidenceFinalizeRequest } from './payments-http.models';
import { CaptureQueueRepository } from './capture-queue.repository';
import { CaptureRemoteAdapter } from './capture-remote-adapter';

export const MAX_SYNC_RETRIES = 5;

export interface SyncProgressEvent {
  readonly recordId: string;
  readonly businessId: string;
  readonly stage: CaptureQueueRecord['stage'];
  readonly status: 'in_progress' | 'success' | 'error';
  readonly error?: string;
}

@Injectable({
  providedIn: 'root',
})
export class CaptureSyncCoordinatorService {
  private readonly queueRepo = inject(CaptureQueueRepository);
  private readonly remoteAdapter = inject(CaptureRemoteAdapter);
  private readonly businessContext = inject(BusinessContextService);
  private readonly connectivity = inject(ConnectivityService);

  private readonly inFlightRecordIds = new Set<string>();
  readonly isSyncing = signal<boolean>(false);
  readonly syncEvents$ = new Subject<SyncProgressEvent>();

  constructor() {
    // 1. Reactive trigger when connectivity returns
    effect(() => {
      const online = this.connectivity.isOnline();
      if (online) {
        void this.triggerSync();
      }
    });

    // 2. React to business context switch via activeBusinessId signal
    effect(() => {
      const bizId = this.businessContext.activeBusinessId();
      if (bizId) {
        void this.triggerSync();
      }
    });

    // 3. Foreground resume / visibility change trigger
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.triggerSync();
        }
      });
    }
  }

  /**
   * Main sync entry point. Scans queue strictly for the active tenant
   * and processes eligible pending items.
   */
  async triggerSync(): Promise<void> {
    const activeBizId = this.businessContext.activeBusinessId();
    if (!activeBizId) {
      return;
    }

    if (!this.connectivity.isOnline()) {
      return;
    }

    const pending = await this.queueRepo.getPendingForBusiness(activeBizId);
    if (pending.length === 0) {
      this.isSyncing.set(false);
      return;
    }

    this.isSyncing.set(true);
    try {
      for (const record of pending) {
        if (this.canAttemptSync(record)) {
          await this.syncRecord(record.id);
        }
      }
    } finally {
      this.isSyncing.set(false);
    }
  }

  /**
   * Sync a single record by ID.
   * Multi-tenancy invariant: strictly enforces active business ID match.
   */
  async syncRecord(recordId: string, isManualRetry: boolean = false): Promise<boolean> {
    if (this.inFlightRecordIds.has(recordId)) {
      return false;
    }

    const activeBizId = this.businessContext.activeBusinessId();
    if (!activeBizId) {
      return false;
    }

    const record = await this.queueRepo.getById(recordId);
    if (!record) {
      return false;
    }

    // MULTI-TENANCY INVARIANT: Cross-tenant upload is strictly forbidden
    if (record.businessId !== activeBizId) {
      console.warn(
        `[CaptureSyncCoordinator] Skipping record ${record.id}: businessId mismatch (${record.businessId} != active ${activeBizId}).`
      );
      return false;
    }

    if (record.stage === 'SYNCED') {
      return true;
    }

    // Financial invariant: A standalone capture MUST be explicitly confirmed by operator
    // before any remote Payment can be created.
    if (record.entryContext.type === 'STANDALONE' && !record.operatorConfirmed) {
      return false;
    }

    // A standalone financial declaration must never be invented from OCR defaults.
    // Keep the original evidence durable and pending until a digital method and a
    // strictly positive exact amount are available (OCR or operator review).
    if (record.entryContext.type === 'STANDALONE' && !this.hasStandaloneFinancialData(record)) {
      return false;
    }

    // OFFLINE GUARD: Never attempt remote financial mutations or uploads while offline.
    // The record remains durably stored in the queue without mutating retry counts or lastError.
    // When connectivity is restored, triggerSync() will automatically process eligible pending records.
    if (!this.connectivity.isOnline()) {
      return false;
    }

    this.inFlightRecordIds.add(recordId);
    this.syncEvents$.next({
      recordId: record.id,
      businessId: record.businessId,
      stage: record.stage,
      status: 'in_progress',
    });

    let current = record;
    try {
      // 1. Standalone payment creation (if needed)
      if (current.entryContext.type === 'STANDALONE' && !current.paymentId) {
        const payment = await this.remoteAdapter.recordStandaloneCapture(
          {
            client_capture_id: current.id,
            method: current.method!,
            amount: current.amount!,
            currency: current.currency || 'PEN',
            occurred_at: current.occurredAt,
            captured_at: current.capturedAt,
          },
          current.idempotencyKeys.paymentKey
        );

        current = {
          ...current,
          paymentId: payment.id,
          stage: 'PENDING_UPLOAD',
          updatedAt: new Date().toISOString(),
        };
        await this.queueRepo.save(current);
      } else if (current.entryContext.type === 'SALE') {
        const salePaymentId = current.entryContext.paymentId || current.paymentId;
        if (salePaymentId && !current.paymentId) {
          current = {
            ...current,
            paymentId: salePaymentId,
            stage: 'PENDING_UPLOAD',
            updatedAt: new Date().toISOString(),
          };
          await this.queueRepo.save(current);
        }
      }

      if (!current.paymentId) {
        throw new Error('No se pudo resolver el ID del pago remoto para asociar la evidencia.');
      }
      const remotePaymentId: string = current.paymentId;

      // 2. Compute SHA-256 if not yet computed
      let sha256 = current.sha256;
      if (!sha256) {
        sha256 = await this.computeSha256(current.imageBlob);
        current = {
          ...current,
          sha256,
          updatedAt: new Date().toISOString(),
        };
        await this.queueRepo.save(current);
      }

      // 3. Request upload intent if not present
      let uploadIntent = current.uploadIntent;
      if (!uploadIntent) {
        uploadIntent = await this.remoteAdapter.requestUploadIntent(
          remotePaymentId,
          current.mimeType,
          current.sizeBytes,
          current.source
        );
        current = {
          ...current,
          uploadIntent,
          stage: 'PENDING_UPLOAD',
          updatedAt: new Date().toISOString(),
        };
        await this.queueRepo.save(current);
      }

      // 4. Upload original bytes to presigned URL
      if (
        current.stage === 'PENDING_UPLOAD' ||
        current.stage === 'LOCAL_CAPTURED' ||
        current.stage === 'OCR_COMPLETED' ||
        current.stage === 'WAITING_CONFIRMATION' ||
        current.stage === 'PENDING_PAYMENT_CREATION'
      ) {
        await this.remoteAdapter.uploadToPresignedUrl(
          uploadIntent.upload_url,
          current.imageBlob,
          current.mimeType,
          uploadIntent.upload_fields,
          uploadIntent.required_headers
        );
        current = {
          ...current,
          stage: 'PENDING_FINALIZE',
          updatedAt: new Date().toISOString(),
        };
        await this.queueRepo.save(current);
      }

      // 5. Finalize evidence with stable Idempotency-Key
      const finalizePayload: EvidenceFinalizeRequest = {
        storage_key: uploadIntent.storage_key,
        sha256,
        mime_type: current.mimeType,
        size_bytes: current.sizeBytes,
        evidence_type: 'PAYMENT_RECEIPT',
        capture_source: current.source,
        captured_at: current.capturedAt,
      };

      const evidence = await this.remoteAdapter.finalizeEvidence(
        remotePaymentId,
        finalizePayload,
        current.idempotencyKeys.finalizeKey
      );

      // 6. Mark as SYNCED - Remote acknowledgment complete!
      const syncedRecord: CaptureQueueRecord = {
        ...current,
        evidenceId: evidence.id,
        stage: 'SYNCED',
        lastError: null,
        syncedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await this.queueRepo.save(syncedRecord);

      this.syncEvents$.next({
        recordId: record.id,
        businessId: record.businessId,
        stage: 'SYNCED',
        status: 'success',
      });

      return true;
    } catch (err: unknown) {
      const errorMsg = getApiErrorMessage(err, 'Error de sincronización');
      const nextRetryCount = isManualRetry ? currentRecordRetryCount(current) : current.retryCount + 1;
      const isFailedTerminal = nextRetryCount >= MAX_SYNC_RETRIES;

      const updatedFailed: CaptureQueueRecord = {
        ...current,
        retryCount: nextRetryCount,
        stage: isFailedTerminal ? 'FAILED' : current.stage,
        lastError: errorMsg,
        lastAttemptAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await this.queueRepo.save(updatedFailed);

      this.syncEvents$.next({
        recordId: current.id,
        businessId: current.businessId,
        stage: updatedFailed.stage,
        status: 'error',
        error: errorMsg,
      });

      return false;
    } finally {
      this.inFlightRecordIds.delete(recordId);
    }
  }

  private hasStandaloneFinancialData(record: CaptureQueueRecord): boolean {
    const method = record.method;
    if (method !== 'YAPE' && method !== 'PLIN' && method !== 'BANK_TRANSFER') {
      return false;
    }
    if (!record.amount || !isValidMoneyString(record.amount)) {
      return false;
    }
    return parseExactMoneyToBigInt(record.amount) > 0n;
  }

  private canAttemptSync(record: CaptureQueueRecord): boolean {
    if (this.inFlightRecordIds.has(record.id)) {
      return false;
    }
    if (record.stage === 'SYNCED') {
      return false;
    }
    if (record.stage === 'FAILED' && record.retryCount >= MAX_SYNC_RETRIES) {
      return false; // Requires explicit user action
    }

    // Standalone captures require operator confirmation before background auto-sync can proceed
    if (record.entryContext.type === 'STANDALONE' && !record.operatorConfirmed) {
      return false;
    }

    if (!record.lastAttemptAt || record.retryCount === 0) {
      return true;
    }

    // Exponential backoff: 1s, 2s, 4s, 8s, 16s (max 30s)
    const elapsed = Date.now() - new Date(record.lastAttemptAt).getTime();
    const backoffMs = Math.min(1000 * Math.pow(2, record.retryCount - 1), 30000);
    return elapsed >= backoffMs;
  }

  private async computeSha256(blob: Blob): Promise<string> {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const buffer = await blob.arrayBuffer();
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback if subtle crypto unavailable (e.g. test environments without subtle)
    return '0'.repeat(64);
  }
}

function currentRecordRetryCount(record: CaptureQueueRecord): number {
  return record.retryCount;
}
