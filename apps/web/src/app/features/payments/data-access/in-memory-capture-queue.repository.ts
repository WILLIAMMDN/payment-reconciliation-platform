import { Injectable } from '@angular/core';
import {
  CaptureQueueRecord,
  StoragePreservationError,
} from '../domain/capture.model';
import { CaptureQueueRepository } from './capture-queue.repository';

@Injectable({
  providedIn: 'root',
})
export class InMemoryCaptureQueueRepository extends CaptureQueueRepository {
  private readonly store = new Map<string, CaptureQueueRecord>();
  private simulateQuotaError = false;

  setSimulateQuotaError(simulate: boolean): void {
    this.simulateQuotaError = simulate;
  }

  override async save(record: CaptureQueueRecord): Promise<void> {
    if (this.simulateQuotaError) {
      throw new StoragePreservationError(
        'Espacio de almacenamiento local insuficiente para preservar la evidencia.'
      );
    }

    const existing = this.store.get(record.id);
    if (existing && existing.businessId !== record.businessId) {
      throw new StoragePreservationError(
        `Violación multi-tenant: No se puede retargetear una captura de ${existing.businessId} a ${record.businessId}.`
      );
    }

    this.store.set(record.id, { ...record });
  }

  override async getById(id: string): Promise<CaptureQueueRecord | null> {
    const item = this.store.get(id);
    return item ? { ...item } : null;
  }

  override async getPendingForBusiness(
    businessId: string
  ): Promise<readonly CaptureQueueRecord[]> {
    const records = Array.from(this.store.values())
      .filter((rec) => rec.businessId === businessId && rec.stage !== 'SYNCED')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return records.map((r) => ({ ...r }));
  }

  override async getAllForBusiness(
    businessId: string,
    limit?: number
  ): Promise<readonly CaptureQueueRecord[]> {
    const records = Array.from(this.store.values())
      .filter((rec) => rec.businessId === businessId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const slice = limit && limit > 0 ? records.slice(0, limit) : records;
    return slice.map((r) => ({ ...r }));
  }

  override async countPendingForBusiness(businessId: string): Promise<number> {
    return Array.from(this.store.values()).filter(
      (rec) => rec.businessId === businessId && rec.stage !== 'SYNCED'
    ).length;
  }

  override async delete(id: string, businessId: string): Promise<void> {
    const item = this.store.get(id);
    if (!item) return;

    if (item.businessId !== businessId) {
      throw new StoragePreservationError(
        'Violación de seguridad: No puedes eliminar una captura perteneciente a otro negocio.'
      );
    }

    if (item.stage !== 'SYNCED') {
      throw new StoragePreservationError(
        'Operación bloqueada: No se puede eliminar una captura que aún no ha sido sincronizada y confirmada por el servidor.'
      );
    }

    this.store.delete(id);
  }

  override async cleanupSynced(
    businessId: string,
    olderThanMs: number = 7 * 24 * 60 * 60 * 1000
  ): Promise<number> {
    const now = Date.now();
    let deletedCount = 0;

    for (const [id, rec] of this.store.entries()) {
      if (rec.businessId === businessId && rec.stage === 'SYNCED') {
        const syncTime = rec.syncedAt ? new Date(rec.syncedAt).getTime() : 0;
        if (syncTime > 0 && now - syncTime > olderThanMs) {
          this.store.delete(id);
          deletedCount++;
        }
      }
    }

    return deletedCount;
  }

  clear(): void {
    this.store.clear();
  }
}
