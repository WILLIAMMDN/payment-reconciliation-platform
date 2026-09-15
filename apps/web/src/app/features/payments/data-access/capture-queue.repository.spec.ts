import { describe, expect, it, beforeEach } from 'vitest';
import { InMemoryCaptureQueueRepository } from './in-memory-capture-queue.repository';
import { CaptureQueueRecord, StoragePreservationError } from '../domain/capture.model';

describe('CaptureQueueRepository Invariants', () => {
  let repo: InMemoryCaptureQueueRepository;

  const mockRecord = (
    id: string,
    businessId: string,
    stage: CaptureQueueRecord['stage'] = 'LOCAL_CAPTURED',
    syncedAt?: string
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
    idempotencyKeys: { paymentKey: 'pay-key-1', finalizeKey: 'fin-key-1' },
    retryCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    syncedAt,
  });

  beforeEach(() => {
    repo = new InMemoryCaptureQueueRepository();
  });

  it('durably persists the original image and retrieves it safely', async () => {
    const record = mockRecord('cap-1', 'biz-1');
    await repo.save(record);

    const retrieved = await repo.getById('cap-1');
    expect(retrieved).toBeTruthy();
    expect(retrieved?.id).toBe('cap-1');
    expect(retrieved?.businessId).toBe('biz-1');
    expect(retrieved?.amount).toBe('25.00');
    expect(retrieved?.sizeBytes).toBe(16);
  });

  it('strictly isolates records by tenant (multi-tenancy invariant)', async () => {
    await repo.save(mockRecord('cap-biz1', 'biz-1'));
    await repo.save(mockRecord('cap-biz2', 'biz-2'));

    const biz1Pending = await repo.getPendingForBusiness('biz-1');
    expect(biz1Pending.length).toBe(1);
    expect(biz1Pending[0].id).toBe('cap-biz1');

    const biz2Pending = await repo.getPendingForBusiness('biz-2');
    expect(biz2Pending.length).toBe(1);
    expect(biz2Pending[0].id).toBe('cap-biz2');
  });

  it('forbids cross-tenant retargeting on update', async () => {
    const record = mockRecord('cap-1', 'biz-1');
    await repo.save(record);

    const retargetAttempt: CaptureQueueRecord = {
      ...record,
      businessId: 'biz-2', // Malicious or buggy tenant change
    };

    await expect(repo.save(retargetAttempt)).rejects.toThrow(StoragePreservationError);
  });

  it('surfaces StoragePreservationError on storage quota failure', async () => {
    repo.setSimulateQuotaError(true);
    const record = mockRecord('cap-1', 'biz-1');

    await expect(repo.save(record)).rejects.toThrow(StoragePreservationError);
  });

  it('blocks deletion of unconfirmed/unsynced captures to prevent evidence loss', async () => {
    const record = mockRecord('cap-1', 'biz-1', 'LOCAL_CAPTURED');
    await repo.save(record);

    await expect(repo.delete('cap-1', 'biz-1')).rejects.toThrow(StoragePreservationError);
    // Item is still preserved
    const stillThere = await repo.getById('cap-1');
    expect(stillThere).not.toBeNull();
  });

  it('allows deletion ONLY after remote acknowledgment (stage SYNCED)', async () => {
    const record = mockRecord('cap-1', 'biz-1', 'SYNCED', new Date().toISOString());
    await repo.save(record);

    await repo.delete('cap-1', 'biz-1');
    const gone = await repo.getById('cap-1');
    expect(gone).toBeNull();
  });

  it('cleanupSynced purges only synced items older than retention threshold', async () => {
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();

    // 1. Old synced -> eligible for purge
    await repo.save(mockRecord('old-synced', 'biz-1', 'SYNCED', eightDaysAgo));
    // 2. Recent synced -> retained
    await repo.save(mockRecord('recent-synced', 'biz-1', 'SYNCED', oneDayAgo));
    // 3. Old unsynced -> NEVER purged!
    await repo.save(mockRecord('old-unsynced', 'biz-1', 'LOCAL_CAPTURED'));

    const deleted = await repo.cleanupSynced('biz-1', 7 * 24 * 60 * 60 * 1000);
    expect(deleted).toBe(1);

    expect(await repo.getById('old-synced')).toBeNull();
    expect(await repo.getById('recent-synced')).not.toBeNull();
    expect(await repo.getById('old-unsynced')).not.toBeNull();
  });
});
