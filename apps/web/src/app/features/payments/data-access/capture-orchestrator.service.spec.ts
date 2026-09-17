import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, beforeEach, vi } from 'vitest';

import { CaptureOrchestratorService } from './capture-orchestrator.service';
import { CaptureQueueRepository } from './capture-queue.repository';
import { InMemoryCaptureQueueRepository } from './in-memory-capture-queue.repository';
import {
  CaptureSyncCoordinatorService,
  SyncProgressEvent,
} from './capture-sync-coordinator.service';
import { FastReceiptOcrService } from './fast-receipt-ocr.service';
import { BusinessContextService } from '../../../core/business/business-context.service';
import { StoragePreservationError } from '../domain/capture.model';

describe('CaptureOrchestratorService', () => {
  let orchestrator: CaptureOrchestratorService;
  let queueRepo: InMemoryCaptureQueueRepository;
  const activeBizSignal = signal('biz-test-1');

  const mockFastOcr = {
    processReceipt: vi.fn(),
    getSession: vi.fn(),
    clearSession: vi.fn(),
  };

  let mockSyncCoordinator: {
    syncRecord: ReturnType<typeof vi.fn>;
    syncEvents$: Subject<SyncProgressEvent>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    activeBizSignal.set('biz-test-1');

    mockSyncCoordinator = {
      syncRecord: vi.fn().mockResolvedValue(true),
      syncEvents$: new Subject<SyncProgressEvent>(),
    };

    mockFastOcr.processReceipt.mockResolvedValue({
      paymentId: 'test-id',
      status: 'found',
      result: {
        amount: { value: '85.00', confidence: 95 },
        payment_method: { value: 'YAPE', confidence: 97 },
        operation_code: { value: '12345678', confidence: 94 },
        counterparty: { value: 'DONA MARIA', confidence: 90 },
        currency: { value: 'PEN', confidence: 99 },
        overallConfidence: 94,
        hasGaps: false,
      },
    });

    TestBed.configureTestingModule({
      providers: [
        CaptureOrchestratorService,
        { provide: CaptureQueueRepository, useClass: InMemoryCaptureQueueRepository },
        { provide: CaptureSyncCoordinatorService, useValue: mockSyncCoordinator },
        { provide: FastReceiptOcrService, useValue: mockFastOcr },
        {
          provide: BusinessContextService,
          useValue: {
            activeBusinessId: activeBizSignal,
          },
        },
      ],
    });

    orchestrator = TestBed.inject(CaptureOrchestratorService);
    queueRepo = TestBed.inject(CaptureQueueRepository) as InMemoryCaptureQueueRepository;
  });

  it('durably persists the original image before standalone sync and returns an immediate session', async () => {
    const fakeFile = new File(['evidence-bytes-original'], 'yape.jpg', { type: 'image/jpeg' });

    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });

    expect(session).toBeTruthy();
    expect(session.clientCaptureId).toBeTruthy();
    expect(session.businessId).toBe('biz-test-1');
    expect(session.stage).toBe('LOCAL_CAPTURED');
    expect(session.operatorConfirmed).toBe(false);

    // Verify it is already in IndexedDB
    const inQueue = await queueRepo.getById(session.clientCaptureId);
    expect(inQueue).not.toBeNull();
    expect(inQueue?.id).toBe(session.clientCaptureId);
    expect(inQueue?.imageBlob).toBe(fakeFile);
    expect(inQueue?.operatorConfirmed).toBe(false);

    // Standalone capture MUST NOT trigger sync before operator confirmation!
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockSyncCoordinator.syncRecord).not.toHaveBeenCalled();
  });

  it('1 & 2. Standalone capture with OCR completed does NOT create payment before confirmation, shows amount and awaits confirmation', async () => {
    mockFastOcr.processReceipt.mockResolvedValueOnce({
      paymentId: 'ocr-yape-45',
      status: 'found',
      result: {
        amount: { value: '45.00', confidence: 96 },
        payment_method: { value: 'YAPE', confidence: 98 },
        operation_code: { value: '99887766', confidence: 95 },
        currency: { value: 'PEN', confidence: 99 },
        overallConfidence: 96,
        hasGaps: false,
      },
    });

    const fakeFile = new File(['receipt-45'], 'yape45.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });

    // Wait for Fast OCR to complete
    await new Promise((resolve) => setTimeout(resolve, 50));

    const inQueue = await queueRepo.getById(session.clientCaptureId);
    expect(inQueue?.stage).toBe('WAITING_CONFIRMATION');
    expect(inQueue?.ocrStatus).toBe('found');
    expect(inQueue?.amount).toBe('45.00');
    expect(inQueue?.method).toBe('YAPE');
    expect(inQueue?.operatorConfirmed).toBe(false);

    // INVARIANT: Fast OCR does NOT automatically create a remote Payment or trigger sync!
    expect(mockSyncCoordinator.syncRecord).not.toHaveBeenCalled();

    // Active session reflects OCR extracted data but remains unconfirmed
    const current = orchestrator.currentSession();
    expect(current?.stage).toBe('WAITING_CONFIRMATION');
    expect(current?.amount).toBe('45.00');
    expect(current?.method).toBe('YAPE');
    expect(current?.operatorConfirmed).toBe(false);
  });

  it('3. User corrects 45 -> 40 before confirming and confirmation triggers sync with 40', async () => {
    mockFastOcr.processReceipt.mockResolvedValueOnce({
      paymentId: 'ocr-yape-45',
      status: 'found',
      result: {
        amount: { value: '45.00', confidence: 96 },
        payment_method: { value: 'YAPE', confidence: 98 },
        currency: { value: 'PEN', confidence: 99 },
        overallConfidence: 96,
      },
    });

    const fakeFile = new File(['receipt'], 'yape.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    // User corrects amount to 40 and confirms
    await orchestrator.confirmCapture(session.clientCaptureId, { amount: '40' });

    const confirmed = await queueRepo.getById(session.clientCaptureId);
    expect(confirmed?.amount).toBe('40.00');
    expect(confirmed?.operatorConfirmed).toBe(true);
    expect(confirmed?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(confirmed?.confirmedAt).toBeTruthy();

    // Now sync is triggered with the confirmed record
    expect(mockSyncCoordinator.syncRecord).toHaveBeenCalledWith(session.clientCaptureId);
  });

  it('4. User corrects method before confirming', async () => {
    mockFastOcr.processReceipt.mockResolvedValueOnce({
      paymentId: 'ocr-plin',
      status: 'found',
      result: {
        amount: { value: '30.00', confidence: 96 },
        payment_method: { value: 'PLIN', confidence: 90 },
        currency: { value: 'PEN', confidence: 99 },
        overallConfidence: 93,
      },
    });

    const fakeFile = new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Operator corrects method to YAPE and confirms
    await orchestrator.confirmCapture(session.clientCaptureId, { method: 'YAPE' });

    const confirmed = await queueRepo.getById(session.clientCaptureId);
    expect(confirmed?.method).toBe('YAPE');
    expect(confirmed?.operatorConfirmed).toBe(true);
    expect(mockSyncCoordinator.syncRecord).toHaveBeenCalledWith(session.clientCaptureId);
  });

  it('5. Rejects confirmation if amount is missing', async () => {
    mockFastOcr.processReceipt.mockResolvedValueOnce({
      paymentId: 'ocr-no-amount',
      status: 'review',
      result: {
        payment_method: { value: 'YAPE', confidence: 95 },
        overallConfidence: 50,
      },
    });

    const fakeFile = new File(['receipt'], 'blurred.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Attempting to confirm without amount must throw
    await expect(orchestrator.confirmCapture(session.clientCaptureId)).rejects.toThrow(
      'Monto de cobro inválido'
    );
    expect(mockSyncCoordinator.syncRecord).not.toHaveBeenCalled();
  });

  it('6. Rejects confirmation if amount is 0', async () => {
    const fakeFile = new File(['receipt'], 'zero.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    await expect(
      orchestrator.confirmCapture(session.clientCaptureId, { amount: '0.00', method: 'YAPE' })
    ).rejects.toThrow('Monto de cobro inválido');

    await expect(
      orchestrator.confirmCapture(session.clientCaptureId, { amount: '0', method: 'YAPE' })
    ).rejects.toThrow('Monto de cobro inválido');

    expect(mockSyncCoordinator.syncRecord).not.toHaveBeenCalled();
  });

  it('8. Refresh / restart preserves durable operator confirmation in queue repository', async () => {
    const fakeFile = new File(['receipt'], 'yape.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    await orchestrator.confirmCapture(session.clientCaptureId, { amount: '60.00', method: 'YAPE' });

    // Simulate browser restart / clearing in-memory state
    orchestrator.clearSession();
    expect(orchestrator.currentSession()).toBeNull();

    // Query durable queue directly
    const durable = await queueRepo.getById(session.clientCaptureId);
    expect(durable).not.toBeNull();
    expect(durable?.operatorConfirmed).toBe(true);
    expect(durable?.confirmedAt).toBeTruthy();
    expect(durable?.stage).toBe('PENDING_PAYMENT_CREATION');
  });

  it('9. Financial invariant: Local mutation after SYNCED is rejected to prevent divergence', async () => {
    const fakeFile = new File(['receipt'], 'yape.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Simulate record marked SYNCED
    const record = await queueRepo.getById(session.clientCaptureId);
    await queueRepo.save({
      ...record!,
      stage: 'SYNCED',
      amount: '50.00',
      syncedAt: new Date().toISOString(),
    });

    // Attempt to update local capture data on a SYNCED record
    await orchestrator.updateCaptureData(session.clientCaptureId, { amount: '999.00' });

    // Record in queue remains unchanged at 50.00
    const unchanged = await queueRepo.getById(session.clientCaptureId);
    expect(unchanged?.amount).toBe('50.00');
    expect(unchanged?.stage).toBe('SYNCED');
  });

  it('10. SALE-linked context triggers sync without standalone confirmation blocking', async () => {
    const fakeFile = new File(['sale-evidence'], 'sale_receipt.jpg', { type: 'image/jpeg' });

    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', {
      type: 'SALE',
      saleId: 'sale-999',
      paymentId: 'pay-existing-1',
    });

    expect(session.entryContext.type).toBe('SALE');
    expect(session.operatorConfirmed).toBe(true);

    // For SALE, payment already exists so sync is triggered immediately for evidence upload
    expect(mockSyncCoordinator.syncRecord).toHaveBeenCalledWith(session.clientCaptureId);
  });

  it('refreshes the visible capture session when background sync completes', async () => {
    const fakeFile = new File(['receipt-bytes'], 'yape.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA');

    await new Promise((resolve) => setTimeout(resolve, 50));
    const queued = await queueRepo.getById(session.clientCaptureId);
    expect(queued).not.toBeNull();

    await queueRepo.save({
      ...queued!,
      stage: 'SYNCED',
      lastError: null,
      syncedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    mockSyncCoordinator.syncEvents$.next({
      recordId: session.clientCaptureId,
      businessId: 'biz-test-1',
      stage: 'SYNCED',
      status: 'success',
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(orchestrator.currentSession()?.stage).toBe('SYNCED');
    expect(orchestrator.currentSession()?.error).toBeNull();
  });

  it('surfaces a background sync error without discarding local evidence', async () => {
    const fakeFile = new File(['receipt-bytes'], 'yape.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA');

    await new Promise((resolve) => setTimeout(resolve, 50));
    const queued = await queueRepo.getById(session.clientCaptureId);
    expect(queued).not.toBeNull();

    await queueRepo.save({
      ...queued!,
      lastError: 'No se pudo conectar con el servidor',
      updatedAt: new Date().toISOString(),
    });

    mockSyncCoordinator.syncEvents$.next({
      recordId: session.clientCaptureId,
      businessId: 'biz-test-1',
      stage: queued!.stage,
      status: 'error',
      error: 'No se pudo conectar con el servidor',
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(orchestrator.currentSession()?.error).toBe('No se pudo conectar con el servidor');
    const preserved = await queueRepo.getById(session.clientCaptureId);
    expect(preserved?.imageBlob).toBe(fakeFile);
  });

  it('INVARIANT: Local OCR failure NEVER discards the captured evidence and awaits review', async () => {
    mockFastOcr.processReceipt.mockRejectedValueOnce(new Error('OCR engine timeout'));

    const fakeFile = new File(['blurred-receipt'], 'unreadable.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });

    await new Promise((resolve) => setTimeout(resolve, 50));

    // The evidence MUST still be safely stored in the durable queue with status 'review'
    const preserved = await queueRepo.getById(session.clientCaptureId);
    expect(preserved).not.toBeNull();
    expect(preserved?.imageBlob).toBe(fakeFile);
    expect(preserved?.ocrStatus).toBe('review');
    expect(preserved?.stage).toBe('WAITING_CONFIRMATION');
    expect(preserved?.operatorConfirmed).toBe(false);
    expect(mockSyncCoordinator.syncRecord).not.toHaveBeenCalled();
  });

  it('blocks capture immediately with StoragePreservationError if local durable storage fails', async () => {
    queueRepo.setSimulateQuotaError(true);

    const fakeFile = new File(['bytes'], 'evidence.jpg', { type: 'image/jpeg' });

    await expect(orchestrator.processCapture(fakeFile, 'CAMERA')).rejects.toThrow(
      StoragePreservationError
    );

    // Sync coordinator should NOT be triggered if persistence failed
    expect(mockSyncCoordinator.syncRecord).not.toHaveBeenCalled();
  });

  it('supports Sale-linked context reusing the exact same engine and preserves sale reference', async () => {
    const fakeFile = new File(['sale-evidence'], 'sale_receipt.jpg', { type: 'image/jpeg' });

    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', {
      type: 'SALE',
      saleId: 'sale-999',
      saleNumber: 'V-00042',
      totalAmount: '120.00',
      currency: 'PEN',
      methodHint: 'PLIN',
      paymentId: 'pay-existing-1',
    });

    expect(session.entryContext.type).toBe('SALE');
    const inQueue = await queueRepo.getById(session.clientCaptureId);
    expect(inQueue?.entryContext.type).toBe('SALE');
    if (inQueue?.entryContext.type === 'SALE') {
      expect(inQueue.entryContext.saleId).toBe('sale-999');
      expect(inQueue.entryContext.saleNumber).toBe('V-00042');
    }
  });

  it('calculates today summary using exact money arithmetic without floating-point inaccuracies', async () => {
    // Enqueue 2 Yape and 1 Plin capture for today
    const now = new Date().toISOString();
    await queueRepo.save({
      id: 'cap-sum-1',
      businessId: 'biz-test-1',
      entryContext: { type: 'STANDALONE' },
      source: 'CAMERA',
      capturedAt: now,
      imageBlob: new Blob(['1']),
      mimeType: 'image/jpeg',
      sizeBytes: 1,
      currency: 'PEN',
      method: 'YAPE',
      amount: '25.00',
      ocrStatus: 'found',
      stage: 'SYNCED',
      idempotencyKeys: { paymentKey: 'p1', finalizeKey: 'f1' },
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await queueRepo.save({
      id: 'cap-sum-2',
      businessId: 'biz-test-1',
      entryContext: { type: 'STANDALONE' },
      source: 'CAMERA',
      capturedAt: now,
      imageBlob: new Blob(['2']),
      mimeType: 'image/jpeg',
      sizeBytes: 1,
      currency: 'PEN',
      method: 'YAPE',
      amount: '0.10',
      ocrStatus: 'found',
      stage: 'SYNCED',
      idempotencyKeys: { paymentKey: 'p2', finalizeKey: 'f2' },
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await queueRepo.save({
      id: 'cap-sum-3',
      businessId: 'biz-test-1',
      entryContext: { type: 'STANDALONE' },
      source: 'CAMERA',
      capturedAt: now,
      imageBlob: new Blob(['3']),
      mimeType: 'image/jpeg',
      sizeBytes: 1,
      currency: 'PEN',
      method: 'PLIN',
      amount: '0.20',
      ocrStatus: 'found',
      stage: 'LOCAL_CAPTURED', // Pending sync
      idempotencyKeys: { paymentKey: 'p3', finalizeKey: 'f3' },
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    const summary = await orchestrator.getTodaySummary('biz-test-1');
    expect(summary.totalCount).toBe(3);
    // 25.00 + 0.10 + 0.20 = 25.30 (in float 0.1 + 0.2 would be 0.30000000000000004)
    expect(summary.totalAmount).toBe('25.30');
    expect(summary.yapeCount).toBe(2);
    expect(summary.yapeAmount).toBe('25.10');
    expect(summary.plinCount).toBe(1);
    expect(summary.plinAmount).toBe('0.20');
    expect(summary.pendingSyncCount).toBe(1);
  });

  it('preserves original review/unreadable ocrStatus when operator confirms with manual corrections', async () => {
    mockFastOcr.processReceipt.mockResolvedValueOnce({
      paymentId: 'ocr-fail',
      status: 'review',
      result: {
        amount: null,
        payment_method: null,
        operation_code: null,
        counterparty: null,
        currency: null,
        overallConfidence: 40,
        hasGaps: true,
      },
    });

    const fakeFile = new File(['blurred-img'], 'blurry.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });

    // Wait for Fast OCR
    await new Promise((resolve) => setTimeout(resolve, 50));

    const inReview = await queueRepo.getById(session.clientCaptureId);
    expect(inReview?.ocrStatus).toBe('review');
    expect(inReview?.stage).toBe('WAITING_CONFIRMATION');

    // Operator enters corrections and confirms
    await orchestrator.confirmCapture(session.clientCaptureId, {
      amount: '75.50',
      method: 'PLIN',
      operationCode: '99887766',
    });

    const confirmed = await queueRepo.getById(session.clientCaptureId);
    expect(confirmed?.operatorConfirmed).toBe(true);
    expect(confirmed?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(confirmed?.amount).toBe('75.50');
    expect(confirmed?.method).toBe('PLIN');
    // Invariant: OCR status must NOT be rewritten to 'found' — OCR truth is preserved independently
    expect(confirmed?.ocrStatus).toBe('review');

    // Active session also reflects the preserved ocrStatus
    const active = orchestrator.currentSession();
    expect(active?.ocrStatus).toBe('review');
    expect(active?.operatorConfirmed).toBe(true);
  });

  it('restores pending unconfirmed standalone capture session from durable queue', async () => {
    const fakeFile = new File(['evidence'], 'receipt.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(orchestrator.currentSession()).not.toBeNull();

    // Session is cleared (e.g. navigation or page reload)
    orchestrator.clearSession();
    expect(orchestrator.currentSession()).toBeNull();

    // Restore pending capture
    const restored = await orchestrator.restorePendingCaptureSession();
    expect(restored).not.toBeNull();
    expect(restored?.clientCaptureId).toBe(session.clientCaptureId);
    expect(restored?.stage).toBe('WAITING_CONFIRMATION');
    expect(restored?.operatorConfirmed).toBe(false);
    expect(orchestrator.currentSession()?.clientCaptureId).toBe(session.clientCaptureId);
  });

  it('accurately distinguishes pendingReviewCount from pendingSyncCount', async () => {
    const fakeFile = new File(['evidence'], 'receipt.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA', { type: 'STANDALONE' });
    await new Promise((resolve) => setTimeout(resolve, 50));

    await orchestrator.refreshPendingCount();
    expect(orchestrator.pendingReviewCount()).toBe(1);
    expect(orchestrator.pendingSyncCount()).toBe(0);
    expect(orchestrator.pendingCount()).toBe(1);

    // Operator confirms
    await orchestrator.confirmCapture(session.clientCaptureId, {
      amount: '85.00',
      method: 'YAPE',
    });

    await orchestrator.refreshPendingCount();
    expect(orchestrator.pendingReviewCount()).toBe(0);
    expect(orchestrator.pendingSyncCount()).toBe(1);
    expect(orchestrator.pendingCount()).toBe(1);
  });
});
