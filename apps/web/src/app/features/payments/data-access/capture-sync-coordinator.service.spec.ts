import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, beforeEach, vi } from 'vitest';

import { CaptureSyncCoordinatorService } from './capture-sync-coordinator.service';
import { CaptureOrchestratorService } from './capture-orchestrator.service';
import { FastReceiptOcrService } from './fast-receipt-ocr.service';
import { CaptureQueueRepository } from './capture-queue.repository';
import { InMemoryCaptureQueueRepository } from './in-memory-capture-queue.repository';
import { CaptureRemoteAdapter } from './capture-remote-adapter';
import { BusinessContextService } from '../../../core/business/business-context.service';
import { ConnectivityService } from '../../../core/connectivity/connectivity.service';
import { CaptureQueueRecord } from '../domain/capture.model';
import { PaymentEvidenceRead, PaymentRead } from './payments-http.models';

describe('CaptureSyncCoordinatorService', () => {
  let coordinator: CaptureSyncCoordinatorService;
  let queueRepo: InMemoryCaptureQueueRepository;
  let connectivity: ConnectivityService;
  const activeBizSignal = signal('biz-alpha');

  const mockRemoteAdapter = {
    recordStandaloneCapture: vi.fn(),
    requestUploadIntent: vi.fn(),
    uploadToPresignedUrl: vi.fn(),
    finalizeEvidence: vi.fn(),
  };

  const mockFastOcr = {
    processReceipt: vi.fn(),
    getSession: vi.fn(),
    clearSession: vi.fn(),
  };

  const createMockRecord = (
    id: string,
    businessId: string,
    stage: CaptureQueueRecord['stage'] = 'LOCAL_CAPTURED',
    options?: Partial<CaptureQueueRecord>
  ): CaptureQueueRecord => ({
    id,
    businessId,
    entryContext: { type: 'STANDALONE' },
    source: 'CAMERA',
    capturedAt: new Date().toISOString(),
    imageBlob: new Blob(['mock-image-bytes'], { type: 'image/jpeg' }),
    mimeType: 'image/jpeg',
    sizeBytes: 16,
    currency: 'PEN',
    method: 'YAPE',
    amount: '25.00',
    ocrStatus: 'found',
    operatorConfirmed: true,
    confirmedAt: new Date().toISOString(),
    stage,
    idempotencyKeys: { paymentKey: 'idemp-pay-1', finalizeKey: 'idemp-fin-1' },
    retryCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...options,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    activeBizSignal.set('biz-alpha');

    mockRemoteAdapter.recordStandaloneCapture.mockResolvedValue({
      id: 'pay-remote-123',
      business_id: 'biz-alpha',
      shift_id: 'shift-1',
      created_by_user_id: 'user-1',
      method: 'YAPE',
      amount: '25.00',
      currency: 'PEN',
      verification_status: 'RECORDED',
      occurred_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      allocation: { payment_id: 'pay-remote-123', sale_id: '', allocated_amount: '25.00', currency: 'PEN' },
    } as PaymentRead);

    mockRemoteAdapter.requestUploadIntent.mockResolvedValue({
      storage_key: 'payments/biz-alpha/evidence/img-123.jpg',
      upload_url: 'https://s3.local/upload-presigned-url',
      expires_at: new Date().toISOString(),
    });

    mockRemoteAdapter.uploadToPresignedUrl.mockResolvedValue(undefined);

    mockRemoteAdapter.finalizeEvidence.mockResolvedValue({
      id: 'evi-remote-999',
      business_id: 'biz-alpha',
      payment_id: 'pay-remote-123',
      storage_key: 'payments/biz-alpha/evidence/img-123.jpg',
      sha256: 'a'.repeat(64),
      mime_type: 'image/jpeg',
      size_bytes: 16,
      evidence_type: 'PAYMENT_RECEIPT',
      capture_source: 'CAMERA',
      status: 'UPLOADED',
      captured_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    } as PaymentEvidenceRead);

    activeBizSignal.set('biz-alpha');

    mockFastOcr.processReceipt.mockResolvedValue({
      paymentId: 'ocr-proc-1',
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
        CaptureSyncCoordinatorService,
        CaptureOrchestratorService,
        { provide: CaptureQueueRepository, useClass: InMemoryCaptureQueueRepository },
        { provide: CaptureRemoteAdapter, useValue: mockRemoteAdapter },
        { provide: FastReceiptOcrService, useValue: mockFastOcr },
        {
          provide: BusinessContextService,
          useValue: {
            activeBusinessId: activeBizSignal,
          },
        },
      ],
    });

    coordinator = TestBed.inject(CaptureSyncCoordinatorService);
    queueRepo = TestBed.inject(CaptureQueueRepository) as InMemoryCaptureQueueRepository;
    connectivity = TestBed.inject(ConnectivityService);
    connectivity.setMockOnline(true);
  });

  it('orchestrates complete sync lifecycle: create payment -> intent -> upload -> finalize -> SYNCED', async () => {
    const record = createMockRecord('cap-1', 'biz-alpha');
    await queueRepo.save(record);

    const success = await coordinator.syncRecord('cap-1');
    expect(success).toBe(true);

    const synced = await queueRepo.getById('cap-1');
    expect(synced?.stage).toBe('SYNCED');
    expect(synced?.paymentId).toBe('pay-remote-123');
    expect(synced?.evidenceId).toBe('evi-remote-999');
    expect(synced?.syncedAt).toBeTruthy();

    expect(mockRemoteAdapter.recordStandaloneCapture).toHaveBeenCalledWith(
      expect.objectContaining({ client_capture_id: 'cap-1', amount: '25.00', method: 'YAPE' }),
      'idemp-pay-1'
    );
    expect(mockRemoteAdapter.requestUploadIntent).toHaveBeenCalledWith(
      'pay-remote-123',
      'image/jpeg',
      16,
      'CAMERA'
    );
    expect(mockRemoteAdapter.uploadToPresignedUrl).toHaveBeenCalledWith(
      'https://s3.local/upload-presigned-url',
      record.imageBlob,
      'image/jpeg',
      undefined,
      undefined
    );
    expect(mockRemoteAdapter.finalizeEvidence).toHaveBeenCalledWith(
      'pay-remote-123',
      expect.objectContaining({ storage_key: 'payments/biz-alpha/evidence/img-123.jpg' }),
      'idemp-fin-1'
    );
  });

  it('1. Refuses to sync standalone capture if operatorConfirmed is false', async () => {
    const unconfirmed = createMockRecord('cap-unconfirmed', 'biz-alpha', 'WAITING_CONFIRMATION', {
      operatorConfirmed: false,
    });
    await queueRepo.save(unconfirmed);

    const success = await coordinator.syncRecord('cap-unconfirmed');
    expect(success).toBe(false);
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();

    // Also triggerSync skips unconfirmed standalone records
    await coordinator.triggerSync();
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();
  });

  it('7. Offline flow: preserves unconfirmed/confirmed item offline, and syncs upon reconnection', async () => {
    // 1. Captured & confirmed offline
    connectivity.setMockOnline(false);

    const record = createMockRecord('cap-offline', 'biz-alpha', 'PENDING_PAYMENT_CREATION', {
      operatorConfirmed: true,
      amount: '55.00',
      method: 'PLIN',
    });
    await queueRepo.save(record);

    // triggerSync while offline does nothing
    await coordinator.triggerSync();
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();

    // 2. Connectivity recovers
    connectivity.setMockOnline(true);
    await coordinator.triggerSync();

    // Remote payment created and evidence synced only after connection recovery
    expect(mockRemoteAdapter.recordStandaloneCapture).toHaveBeenCalledWith(
      expect.objectContaining({ client_capture_id: 'cap-offline', amount: '55.00', method: 'PLIN' }),
      expect.any(String)
    );
    const synced = await queueRepo.getById('cap-offline');
    expect(synced?.stage).toBe('SYNCED');
  });

  it('regression: direct syncRecord() while offline makes 0 remote calls, leaves retryCount at 0, leaves lastError null, and reconnect triggerSync() completes it', async () => {
    connectivity.setMockOnline(false);

    const record = createMockRecord('cap-direct-offline', 'biz-alpha', 'PENDING_PAYMENT_CREATION', {
      operatorConfirmed: true,
      amount: '55.00',
      method: 'PLIN',
      retryCount: 0,
      lastError: null,
    });
    await queueRepo.save(record);

    // Direct invocation while offline must return false immediately
    const success = await coordinator.syncRecord('cap-direct-offline');
    expect(success).toBe(false);

    // Invariant: 0 remote calls across all adapter operations
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.requestUploadIntent).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.uploadToPresignedUrl).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.finalizeEvidence).not.toHaveBeenCalled();

    // Invariant: durable queue record remains intact with 0 retries and no error
    const stored = await queueRepo.getById('cap-direct-offline');
    expect(stored?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(stored?.operatorConfirmed).toBe(true);
    expect(stored?.retryCount).toBe(0);
    expect(stored?.lastError).toBeNull();
    expect(stored?.lastAttemptAt).toBeUndefined();

    // Manual retry while still offline also returns false without attempting remote mutations
    const retrySuccess = await coordinator.syncRecord('cap-direct-offline', true);
    expect(retrySuccess).toBe(false);
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();

    const storedAfterRetry = await queueRepo.getById('cap-direct-offline');
    expect(storedAfterRetry?.retryCount).toBe(0);
    expect(storedAfterRetry?.lastError).toBeNull();

    // Reconnection: connectivity recovers and triggerSync completes sync
    connectivity.setMockOnline(true);
    await coordinator.triggerSync();

    expect(mockRemoteAdapter.recordStandaloneCapture).toHaveBeenCalledWith(
      expect.objectContaining({ client_capture_id: 'cap-direct-offline', amount: '55.00', method: 'PLIN' }),
      expect.any(String)
    );
    const synced = await queueRepo.getById('cap-direct-offline');
    expect(synced?.stage).toBe('SYNCED');
    expect(synced?.paymentId).toBe('pay-remote-123');
    expect(synced?.evidenceId).toBe('evi-remote-999');
  });

  it('regression: real confirmation path (orchestrator.confirmCapture) while offline makes 0 remote calls, preserves PENDING_PAYMENT_CREATION, and completes upon reconnection', async () => {
    const orchestrator = TestBed.inject(CaptureOrchestratorService);

    // 1. Capture while offline
    connectivity.setMockOnline(false);

    const fakeFile = new File(['offline-evidence-bytes'], 'offline_receipt.jpg', { type: 'image/jpeg' });
    const session = await orchestrator.processCapture(fakeFile, 'CAMERA');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(session.operatorConfirmed).toBe(false);
    expect(session.stage).toBe('LOCAL_CAPTURED');
    expect(orchestrator.currentSession()?.stage).toBe('WAITING_CONFIRMATION');
    expect(orchestrator.pendingReviewCount()).toBe(1);
    expect(orchestrator.pendingSyncCount()).toBe(0);

    // 2. Real confirmation path invoked by operator while offline
    await orchestrator.confirmCapture(session.clientCaptureId, {
      amount: '85.00',
      method: 'YAPE',
      operationCode: '12345678',
    });

    // Invariant: 0 remote calls attempted during offline confirmation
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.requestUploadIntent).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.uploadToPresignedUrl).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.finalizeEvidence).not.toHaveBeenCalled();

    // Durable queue state in IndexedDB / repo
    const confirmedRecord = await queueRepo.getById(session.clientCaptureId);
    expect(confirmedRecord?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(confirmedRecord?.operatorConfirmed).toBe(true);
    expect(confirmedRecord?.retryCount).toBe(0);
    expect(confirmedRecord?.lastError).toBeNull();
    expect(confirmedRecord?.amount).toBe('85.00');
    expect(confirmedRecord?.method).toBe('YAPE');
    expect(confirmedRecord?.ocrStatus).toBe('found'); // Preserves OCR status truth

    // Orchestrator active session state
    const currentSession = orchestrator.currentSession();
    expect(currentSession?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(currentSession?.operatorConfirmed).toBe(true);
    expect(currentSession?.error).toBeNull(); // No misleading error banner
    expect(orchestrator.pendingSyncCount()).toBe(1);
    expect(orchestrator.pendingReviewCount()).toBe(0);

    // 3. Connectivity restored: triggerSync completes full sync
    connectivity.setMockOnline(true);
    await coordinator.triggerSync();

    expect(mockRemoteAdapter.recordStandaloneCapture).toHaveBeenCalledWith(
      expect.objectContaining({ client_capture_id: session.clientCaptureId, amount: '85.00', method: 'YAPE' }),
      expect.any(String)
    );
    const syncedRecord = await queueRepo.getById(session.clientCaptureId);
    expect(syncedRecord?.stage).toBe('SYNCED');
    expect(syncedRecord?.paymentId).toBe('pay-remote-123');
    expect(syncedRecord?.evidenceId).toBe('evi-remote-999');

    // Orchestrator updates to synced
    expect(orchestrator.currentSession()?.stage).toBe('SYNCED');
    expect(orchestrator.pendingSyncCount()).toBe(0);
  });

  it('11 & 12. Retries do NOT create duplicate payments and use stable Idempotency-Key', async () => {
    // Step 1: Payment was already created in an earlier attempt, but upload failed
    const record = createMockRecord('cap-retry', 'biz-alpha', 'PENDING_UPLOAD', {
      paymentId: 'pay-existing-999',
      idempotencyKeys: { paymentKey: 'stable-pay-key', finalizeKey: 'stable-fin-key' },
    });
    await queueRepo.save(record);

    const success = await coordinator.syncRecord('cap-retry');
    expect(success).toBe(true);

    // INVARIANT: recordStandaloneCapture was NOT called again because paymentId exists!
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();

    // Finalize used the exact stable finalizeKey
    expect(mockRemoteAdapter.finalizeEvidence).toHaveBeenCalledWith(
      'pay-existing-999',
      expect.any(Object),
      'stable-fin-key'
    );
  });

  it('13 & 14. Upload failure preserves local evidence and subsequent retry completes sync', async () => {
    const originalBlob = new Blob(['high-res-evidence'], { type: 'image/jpeg' });
    const record = createMockRecord('cap-upload-fail', 'biz-alpha', 'PENDING_PAYMENT_CREATION', {
      imageBlob: originalBlob,
    });
    await queueRepo.save(record);

    // First attempt fails during uploadToPresignedUrl
    mockRemoteAdapter.uploadToPresignedUrl.mockRejectedValueOnce(new Error('S3 Network timeout'));

    const firstSuccess = await coordinator.syncRecord('cap-upload-fail');
    expect(firstSuccess).toBe(false);

    // 13. Evidence Blob is still safely in local storage
    const stored = await queueRepo.getById('cap-upload-fail');
    expect(stored).not.toBeNull();
    expect(stored?.imageBlob).toBe(originalBlob);
    expect(stored?.paymentId).toBe('pay-remote-123'); // Payment was created

    // 14. Retry succeeds
    mockRemoteAdapter.uploadToPresignedUrl.mockResolvedValueOnce(undefined);
    const retrySuccess = await coordinator.syncRecord('cap-upload-fail', true);
    expect(retrySuccess).toBe(true);

    const finalRecord = await queueRepo.getById('cap-upload-fail');
    expect(finalRecord?.stage).toBe('SYNCED');
  });

  it('18. Original evidence Blob is NOT transformed or replaced for upload', async () => {
    const uniqueOriginalBlob = new Blob(['pure-unaltered-camera-bytes-sha256'], { type: 'image/jpeg' });
    const record = createMockRecord('cap-original-blob', 'biz-alpha', 'PENDING_PAYMENT_CREATION', {
      imageBlob: uniqueOriginalBlob,
    });
    await queueRepo.save(record);

    await coordinator.syncRecord('cap-original-blob');

    // Verify uploadToPresignedUrl was called with the exact same Blob reference
    expect(mockRemoteAdapter.uploadToPresignedUrl).toHaveBeenCalledWith(
      'https://s3.local/upload-presigned-url',
      uniqueOriginalBlob,
      'image/jpeg',
      undefined,
      undefined
    );
  });

  it('does not create a standalone financial fact until method and positive exact amount are known', async () => {
    const missingAmount = createMockRecord('cap-await-ocr', 'biz-alpha', 'LOCAL_CAPTURED', {
      amount: null,
      method: 'YAPE',
      ocrStatus: 'reading',
    });
    await queueRepo.save(missingAmount);

    expect(await coordinator.syncRecord('cap-await-ocr')).toBe(false);
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();

    const zeroAmount = createMockRecord('cap-zero', 'biz-alpha', 'OCR_COMPLETED', { amount: '0.00' });
    await queueRepo.save(zeroAmount);
    expect(await coordinator.syncRecord('cap-zero')).toBe(false);
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();
  });

  it('MULTI-TENANCY SAFETY: Refuses to sync tenant A item when active business is tenant B', async () => {
    // Record belongs to tenant 'biz-beta'
    const record = createMockRecord('cap-other-tenant', 'biz-beta');
    await queueRepo.save(record);

    // Active context is 'biz-alpha'
    activeBizSignal.set('biz-alpha');

    const success = await coordinator.syncRecord('cap-other-tenant');
    expect(success).toBe(false);

    // Remote adapter was never called
    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.uploadToPresignedUrl).not.toHaveBeenCalled();

    // Record remains untouched in queue
    const unchanged = await queueRepo.getById('cap-other-tenant');
    expect(unchanged?.stage).toBe('LOCAL_CAPTURED');
  });

  it('resumes from PENDING_FINALIZE stage without re-creating payment or re-uploading bytes', async () => {
    const record = createMockRecord('cap-finalize-only', 'biz-alpha', 'PENDING_FINALIZE', {
      paymentId: 'pay-existing-555',
      uploadIntent: {
        storage_key: 'payments/biz-alpha/evidence/already-uploaded.jpg',
        upload_url: 'https://s3.local/uploaded',
        expires_at: new Date().toISOString(),
      },
      sha256: 'b'.repeat(64),
    });
    await queueRepo.save(record);

    const success = await coordinator.syncRecord('cap-finalize-only');
    expect(success).toBe(true);

    expect(mockRemoteAdapter.recordStandaloneCapture).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.requestUploadIntent).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.uploadToPresignedUrl).not.toHaveBeenCalled();
    expect(mockRemoteAdapter.finalizeEvidence).toHaveBeenCalledWith(
      'pay-existing-555',
      expect.objectContaining({ storage_key: 'payments/biz-alpha/evidence/already-uploaded.jpg' }),
      'idemp-fin-1'
    );
  });

  it('increments retryCount and preserves failure state on remote error', async () => {
    mockRemoteAdapter.recordStandaloneCapture.mockRejectedValueOnce(new Error('Gateway timeout 504'));

    const record = createMockRecord('cap-fail-1', 'biz-alpha');
    await queueRepo.save(record);

    const success = await coordinator.syncRecord('cap-fail-1');
    expect(success).toBe(false);

    const failed = await queueRepo.getById('cap-fail-1');
    expect(failed?.retryCount).toBe(1);
    expect(failed?.lastError).toContain('Gateway timeout 504');
    expect(failed?.stage).toBe('LOCAL_CAPTURED');
  });
});
