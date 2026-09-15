import { CaptureQueueRecord } from '../domain/capture.model';

/**
 * Port for durable local persistence of captured payment receipts.
 */
export abstract class CaptureQueueRepository {
  /**
   * Durably persist or update a capture item.
   * Throws StoragePreservationError if storage quota or IndexedDB transaction fails.
   */
  abstract save(record: CaptureQueueRecord): Promise<void>;

  /**
   * Retrieve an item by client capture ID.
   */
  abstract getById(id: string): Promise<CaptureQueueRecord | null>;

  /**
   * Retrieve all items awaiting synchronization for a specific tenant.
   * Multi-tenancy invariant: strictly scoped by businessId.
   */
  abstract getPendingForBusiness(businessId: string): Promise<readonly CaptureQueueRecord[]>;

  /**
   * Retrieve all items (pending and synced) for a specific tenant.
   */
  abstract getAllForBusiness(
    businessId: string,
    limit?: number
  ): Promise<readonly CaptureQueueRecord[]>;

  /**
   * Count items awaiting synchronization for a specific tenant.
   */
  abstract countPendingForBusiness(businessId: string): Promise<number>;

  /**
   * Safe deletion: Only permitted when stage is SYNCED and evidence is acknowledged,
   * to guarantee that the local copy is never destroyed before remote preservation.
   */
  abstract delete(id: string, businessId: string): Promise<void>;

  /**
   * Purge old synced records according to retention policy (default: older than 7 days).
   * Unsynced records are NEVER purged by this method.
   */
  abstract cleanupSynced(businessId: string, olderThanMs?: number): Promise<number>;
}
