import { Injectable, inject, signal } from '@angular/core';

import { BusinessContextService } from '../../../core/business/business-context.service';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';
import { addExactMoney, normalizeMoneyInput } from '../../../shared/domain/money';
import {
  CaptureEntryContext,
  CaptureOcrStatus,
  CaptureQueueRecord,
  CaptureQueueStage,
  StoragePreservationError,
} from '../domain/capture.model';
import {
  EvidenceCaptureSource,
  PaymentMethod,
} from './payments-http.models';
import { CaptureQueueRepository } from './capture-queue.repository';
import { CaptureSyncCoordinatorService } from './capture-sync-coordinator.service';
import { FastReceiptOcrService } from './fast-receipt-ocr.service';

export interface ActiveCaptureSession {
  readonly clientCaptureId: string;
  readonly businessId: string;
  readonly entryContext: CaptureEntryContext;
  readonly capturedAt: string;
  readonly previewUrl: string;
  readonly originalFile: File | Blob;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly stage: CaptureQueueStage;
  readonly ocrStatus: CaptureOcrStatus;
  readonly amount?: string | null;
  readonly currency: string;
  readonly method?: PaymentMethod | null;
  readonly operationCode?: string | null;
  readonly recipient?: string | null;
  readonly occurredAt?: string | null;
  readonly ocrConfidence?: number;
  readonly hasGaps?: boolean;
  readonly error?: string | null;
}

export interface TodayCaptureSummary {
  readonly totalCount: number;
  readonly totalAmount: string;
  readonly yapeCount: number;
  readonly yapeAmount: string;
  readonly plinCount: number;
  readonly plinAmount: string;
  readonly transferCount: number;
  readonly transferAmount: string;
  readonly pendingSyncCount: number;
  readonly needsReviewCount: number;
}

@Injectable({
  providedIn: 'root',
})
export class CaptureOrchestratorService {
  private readonly queueRepo = inject(CaptureQueueRepository);
  private readonly syncCoordinator = inject(CaptureSyncCoordinatorService);
  private readonly fastOcr = inject(FastReceiptOcrService);
  private readonly businessContext = inject(BusinessContextService);

  readonly currentSession = signal<ActiveCaptureSession | null>(null);
  readonly pendingCount = signal<number>(0);

  constructor() {
    // Keep the visible capture session in sync with the durable queue. The
    // background coordinator is allowed to finish after the result card has
    // rendered, so the UI must observe its final state instead of assuming
    // that every online record is still synchronizing forever.
    this.syncCoordinator.syncEvents$.subscribe((event) => {
      void this.refreshPendingCount();
      void this.refreshActiveSessionFromQueue(event.recordId);
    });
  }

  async refreshPendingCount(): Promise<void> {
    const bizId = this.businessContext.activeBusinessId();
    if (!bizId) {
      this.pendingCount.set(0);
      return;
    }
    const count = await this.queueRepo.countPendingForBusiness(bizId);
    this.pendingCount.set(count);
  }

  private async refreshActiveSessionFromQueue(recordId: string): Promise<void> {
    const current = this.currentSession();
    if (!current || current.clientCaptureId !== recordId) {
      return;
    }

    const record = await this.queueRepo.getById(recordId);
    if (!record || record.businessId !== current.businessId) {
      return;
    }

    this.currentSession.set({
      ...current,
      stage: record.stage,
      ocrStatus: record.ocrStatus,
      amount: record.amount,
      currency: record.currency,
      method: record.method,
      operationCode: record.operationCode,
      recipient: record.recipient,
      occurredAt: record.occurredAt,
      ocrConfidence: record.ocrConfidence,
      error: record.lastError ?? null,
    });
  }

  /**
   * Main capture execution pipeline:
   * 1. Validate active business context (multi-tenant safety).
   * 2. Durably preserve the original image Blob in IndexedDB BEFORE proceeding.
   * 3. Run Fast OCR in parallel (does not block local preservation).
   * 4. Enqueue background sync.
   * 5. Emit immediate reactive session state for UI continuation.
   */
  async processCapture(
    file: File | Blob,
    source: EvidenceCaptureSource,
    context: CaptureEntryContext = { type: 'STANDALONE' }
  ): Promise<ActiveCaptureSession> {
    const businessId = this.businessContext.activeBusinessId();
    if (!businessId) {
      throw new StoragePreservationError(
        'No se puede capturar: no hay un negocio activo seleccionado.'
      );
    }

    const clientCaptureId = generateIdempotencyKey();
    const paymentKey = generateIdempotencyKey();
    const finalizeKey = generateIdempotencyKey();

    let previewUrl = '';
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        previewUrl = URL.createObjectURL(file);
      } catch {
        // Fallback for non-browser or test environments
      }
    }

    const initialCurrency =
      context.type === 'SALE' && context.currency ? context.currency : 'PEN';
    const initialAmount =
      context.type === 'SALE' && context.totalAmount ? context.totalAmount : null;
    const initialMethod = context.methodHint ?? null;

    const initialRecord: CaptureQueueRecord = {
      id: clientCaptureId,
      businessId,
      entryContext: context,
      source,
      capturedAt: new Date().toISOString(),
      imageBlob: file,
      mimeType: file.type || 'image/jpeg',
      sizeBytes: file.size || 0,
      currency: initialCurrency,
      method: initialMethod,
      amount: initialAmount,
      ocrStatus: 'reading',
      stage: 'LOCAL_CAPTURED',
      idempotencyKeys: { paymentKey, finalizeKey },
      retryCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // STEP 1: DURABLY PRESERVE ORIGINAL EVIDENCE IN INDEXEDDB FIRST!
    await this.queueRepo.save(initialRecord);
    void this.refreshPendingCount();

    const session: ActiveCaptureSession = {
      clientCaptureId,
      businessId,
      entryContext: context,
      capturedAt: initialRecord.capturedAt,
      previewUrl,
      originalFile: file,
      mimeType: initialRecord.mimeType,
      sizeBytes: initialRecord.sizeBytes,
      stage: 'LOCAL_CAPTURED',
      ocrStatus: 'reading',
      amount: initialAmount,
      currency: initialCurrency,
      method: initialMethod,
      operationCode: null,
      recipient: null,
      occurredAt: null,
      error: null,
    };
    this.currentSession.set(session);

    // STEP 2: FAST OCR EXTRACTION
    const fileForOcr =
      file instanceof File
        ? file
        : new File([file], 'evidence.jpg', { type: initialRecord.mimeType });

    void this.runFastOcr(clientCaptureId, fileForOcr, initialRecord);

    // STEP 3: Sale-linked evidence can start uploading immediately because the
    // Payment already exists. Standalone capture waits for OCR/operator review
    // so we never create a financial fact with guessed method/amount values.
    if (context.type === 'SALE' && context.paymentId) {
      void this.syncCoordinator.syncRecord(clientCaptureId);
    }

    return session;
  }

  private async runFastOcr(
    clientCaptureId: string,
    file: File,
    baseRecord: CaptureQueueRecord
  ): Promise<void> {
    try {
      const ocrSession = await this.fastOcr.processReceipt(clientCaptureId, file);
      const res = ocrSession.result;

      // Map method
      let detectedMethod = baseRecord.method;
      if (!detectedMethod && res?.payment_method?.value) {
        const val = res.payment_method.value.toUpperCase();
        if (val === 'YAPE' || val === 'PLIN' || val === 'BANK_TRANSFER') {
          detectedMethod = val as PaymentMethod;
        }
      }

      // Map amount
      let detectedAmount = baseRecord.amount;
      if (!detectedAmount && res?.amount?.value) {
        detectedAmount = normalizeMoneyInput(res.amount.value);
      }

      const updatedRecord: CaptureQueueRecord = {
        ...baseRecord,
        stage: 'OCR_COMPLETED',
        ocrStatus: ocrSession.status,
        ocrConfidence: res?.overallConfidence,
        method: detectedMethod,
        amount: detectedAmount,
        currency: res?.currency?.value || baseRecord.currency,
        operationCode: res?.operation_code?.value || null,
        recipient: res?.counterparty?.value || null,
        occurredAt: res?.occurred_at?.value || null,
        updatedAt: new Date().toISOString(),
      };

      await this.queueRepo.save(updatedRecord);

      // Update current session if matching
      const curr = this.currentSession();
      if (curr && curr.clientCaptureId === clientCaptureId) {
        this.currentSession.set({
          ...curr,
          stage: 'OCR_COMPLETED',
          ocrStatus: ocrSession.status,
          ocrConfidence: res?.overallConfidence,
          hasGaps: res?.hasGaps,
          amount: detectedAmount,
          method: detectedMethod,
          operationCode: res?.operation_code?.value || null,
          recipient: res?.counterparty?.value || null,
          occurredAt: res?.occurred_at?.value || null,
          error: null,
        });
      }

      // Sync coordinator can now proceed with extracted values
      void this.syncCoordinator.syncRecord(clientCaptureId);
    } catch {
      // Local OCR failure MUST NOT discard the captured image!
      const fallbackRecord: CaptureQueueRecord = {
        ...baseRecord,
        stage: 'OCR_COMPLETED',
        ocrStatus: 'review',
        updatedAt: new Date().toISOString(),
      };
      await this.queueRepo.save(fallbackRecord);

      const curr = this.currentSession();
      if (curr && curr.clientCaptureId === clientCaptureId) {
        this.currentSession.set({
          ...curr,
          stage: 'OCR_COMPLETED',
          ocrStatus: 'review',
          error: null,
        });
      }

      void this.syncCoordinator.syncRecord(clientCaptureId);
    }
  }

  /**
   * Allows operator review/corrections on extracted values.
   */
  async updateCaptureData(
    clientCaptureId: string,
    updates: {
      readonly amount?: string;
      readonly method?: PaymentMethod;
      readonly operationCode?: string;
      readonly recipient?: string;
      readonly occurredAt?: string;
    }
  ): Promise<void> {
    const record = await this.queueRepo.getById(clientCaptureId);
    if (!record) return;

    let normalizedAmount = record.amount;
    if (updates.amount !== undefined) {
      normalizedAmount = normalizeMoneyInput(updates.amount) || record.amount;
    }

    const updated: CaptureQueueRecord = {
      ...record,
      amount: normalizedAmount,
      method: updates.method !== undefined ? updates.method : record.method,
      operationCode:
        updates.operationCode !== undefined
          ? updates.operationCode
          : record.operationCode,
      recipient:
        updates.recipient !== undefined ? updates.recipient : record.recipient,
      occurredAt:
        updates.occurredAt !== undefined ? updates.occurredAt : record.occurredAt,
      ocrStatus: 'found',
      lastError: null,
      updatedAt: new Date().toISOString(),
    };

    await this.queueRepo.save(updated);

    const curr = this.currentSession();
    if (curr && curr.clientCaptureId === clientCaptureId) {
      this.currentSession.set({
        ...curr,
        amount: updated.amount,
        method: updated.method,
        operationCode: updated.operationCode,
        recipient: updated.recipient,
        occurredAt: updated.occurredAt,
        ocrStatus: 'found',
        error: null,
      });
    }

    // Trigger sync if not yet synced
    if (updated.stage !== 'SYNCED') {
      void this.syncCoordinator.syncRecord(clientCaptureId);
    }
  }

  /**
   * Aggregates today's digital captures without floating-point arithmetic.
   */
  async getTodaySummary(businessId: string): Promise<TodayCaptureSummary> {
    const records = await this.queueRepo.getAllForBusiness(businessId);
    const todayStr = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    let totalCount = 0;
    const totalAmounts: string[] = [];
    let yapeCount = 0;
    const yapeAmounts: string[] = [];
    let plinCount = 0;
    const plinAmounts: string[] = [];
    let transferCount = 0;
    const transferAmounts: string[] = [];
    let pendingSyncCount = 0;
    let needsReviewCount = 0;

    for (const rec of records) {
      const isToday = rec.capturedAt.startsWith(todayStr);
      if (rec.stage !== 'SYNCED') {
        pendingSyncCount++;
      }
      if (rec.ocrStatus === 'review' || rec.ocrStatus === 'unreadable') {
        needsReviewCount++;
      }

      if (isToday) {
        totalCount++;
        const amt = rec.amount || '0.00';
        totalAmounts.push(amt);

        if (rec.method === 'YAPE') {
          yapeCount++;
          yapeAmounts.push(amt);
        } else if (rec.method === 'PLIN') {
          plinCount++;
          plinAmounts.push(amt);
        } else if (rec.method === 'BANK_TRANSFER') {
          transferCount++;
          transferAmounts.push(amt);
        }
      }
    }

    return {
      totalCount,
      totalAmount: totalAmounts.length > 0 ? addExactMoney(...totalAmounts) : '0.00',
      yapeCount,
      yapeAmount: yapeAmounts.length > 0 ? addExactMoney(...yapeAmounts) : '0.00',
      plinCount,
      plinAmount: plinAmounts.length > 0 ? addExactMoney(...plinAmounts) : '0.00',
      transferCount,
      transferAmount:
        transferAmounts.length > 0 ? addExactMoney(...transferAmounts) : '0.00',
      pendingSyncCount,
      needsReviewCount,
    };
  }

  clearSession(): void {
    const current = this.currentSession();
    if (current?.previewUrl) {
      try {
        URL.revokeObjectURL(current.previewUrl);
      } catch {
        // Ignore
      }
    }
    this.currentSession.set(null);
  }
}
