import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, beforeEach, vi } from 'vitest';

import { CaptureSyncCoordinatorService } from './capture-sync-coordinator.service';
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

    TestBed.configureTestingModule({
      providers: [
        CaptureSyncCoordinatorService,
        { provide: CaptureQueueRepository, useClass: InMemoryCaptureQueueRepository },
        { provide: CaptureRemoteAdapter, useValue: mockRemoteAdapter },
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
