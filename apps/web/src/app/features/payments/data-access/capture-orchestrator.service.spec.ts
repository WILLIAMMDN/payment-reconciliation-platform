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

    // Verify it is already in IndexedDB
    const inQueue = await queueRepo.getById(session.clientCaptureId);
    expect(inQueue).not.toBeNull();
    expect(inQueue?.id).toBe(session.clientCaptureId);
    expect(inQueue?.imageBlob).toBe(fakeFile);

    // Standalone synchronization is triggered only after OCR has produced financial data.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockSyncCoordinator.syncRecord).toHaveBeenCalledWith(session.clientCaptureId);
  });

  it('runs Fast OCR and updates the queued record with extracted amount/provider/operation', async () => {
    const fakeFile = new File(['receipt-bytes'], 'plin.jpg', { type: 'image/jpeg' });

    const session = await orchestrator.processCapture(fakeFile, 'CAMERA');

    // Wait a tick for async Fast OCR promise to settle
    await new Promise((resolve) => setTimeout(resolve, 50));

    const updated = await queueRepo.getById(session.clientCaptureId);
    expect(updated?.stage).toBe('OCR_COMPLETED');
    expect(updated?.ocrStatus).toBe('found');
    expect(updated?.amount).toBe('85.00');
    expect(updated?.method).toBe('YAPE');
    expect(updated?.operationCode).toBe('12345678');
    expect(updated?.recipient).toBe('DONA MARIA');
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

  it('INVARIANT: Local OCR failure NEVER discards the captured evidence', async () => {
    mockFastOcr.processReceipt.mockRejectedValueOnce(new Error('OCR engine timeout'));

    const fakeFile = new File(['blurred-receipt'], 'unreadable.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA');

    await new Promise((resolve) => setTimeout(resolve, 50));

    // The evidence MUST still be safely stored in the durable queue with status 'review'
    const preserved = await queueRepo.getById(session.clientCaptureId);
    expect(preserved).not.toBeNull();
    expect(preserved?.imageBlob).toBe(fakeFile);
    expect(preserved?.ocrStatus).toBe('review');
    expect(preserved?.stage).toBe('OCR_COMPLETED');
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
});
