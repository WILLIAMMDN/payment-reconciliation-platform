import { Injectable } from '@angular/core';
import {
  CaptureQueueRecord,
  StoragePreservationError,
} from '../domain/capture.model';
import { CaptureQueueRepository } from './capture-queue.repository';

export const CAPTURE_DB_NAME = 'qadra_capture_v2';
export const CAPTURE_DB_VERSION = 1;
export const CAPTURE_STORE_NAME = 'capture_queue';

@Injectable({
  providedIn: 'root',
})
export class IndexedDbCaptureQueueRepository extends CaptureQueueRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private async getDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      throw new StoragePreservationError(
        'IndexedDB no está disponible en este navegador o entorno.'
      );
    }

    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(CAPTURE_DB_NAME, CAPTURE_DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(CAPTURE_STORE_NAME)) {
            const store = db.createObjectStore(CAPTURE_STORE_NAME, {
              keyPath: 'id',
            });
            store.createIndex('by_business', 'businessId', { unique: false });
            store.createIndex('by_business_stage', ['businessId', 'stage'], {
              unique: false,
            });
            store.createIndex('by_created_at', 'createdAt', { unique: false });
          }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(
            new StoragePreservationError(
              'No se pudo abrir la base de datos local para la cola de capturas.',
              request.error
            )
          );
        request.onblocked = () =>
          reject(
            new StoragePreservationError(
              'Base de datos local bloqueada por otra versión o pestaña.'
            )
          );
      });
    }

    return this.dbPromise;
  }

  override async save(record: CaptureQueueRecord): Promise<void> {
    const db = await this.getDb();

    // Verify existing record to prevent cross-tenant retargeting
    const existing = await this.getById(record.id);
    if (existing && existing.businessId !== record.businessId) {
      throw new StoragePreservationError(
        `Violación multi-tenant: No se puede retargetear una captura de ${existing.businessId} a ${record.businessId}.`
      );
    }

    return new Promise<void>((resolve, reject) => {
      try {
        const transaction = db.transaction([CAPTURE_STORE_NAME], 'readwrite');
        const store = transaction.objectStore(CAPTURE_STORE_NAME);
        const putRequest = store.put(record);

        putRequest.onsuccess = () => resolve();
        putRequest.onerror = (event) => {
          const target = event.target as IDBRequest;
          const error = target?.error;
          const isQuota =
            error?.name === 'QuotaExceededError' ||
            error?.message?.toLowerCase().includes('quota');
          reject(
            new StoragePreservationError(
              isQuota
                ? 'Espacio de almacenamiento local insuficiente para preservar la evidencia.'
                : 'Error al persistir la captura en la base de datos local.',
              error
            )
          );
        };

        transaction.onerror = (event) => {
          const target = event.target as IDBTransaction;
          const error = target?.error;
          const isQuota =
            error?.name === 'QuotaExceededError' ||
            error?.message?.toLowerCase().includes('quota');
          reject(
            new StoragePreservationError(
              isQuota
                ? 'Espacio de almacenamiento local insuficiente para preservar la evidencia.'
                : 'Error en la transacción de almacenamiento local.',
              error
            )
          );
        };
      } catch (err: unknown) {
        const isQuota =
          (err as Error)?.name === 'QuotaExceededError' ||
          (err as Error)?.message?.toLowerCase().includes('quota');
        reject(
          new StoragePreservationError(
            isQuota
              ? 'Espacio de almacenamiento local insuficiente para preservar la evidencia.'
              : 'Fallo inesperado al acceder al almacenamiento local.',
            err
          )
        );
      }
    });
  }

  override async getById(id: string): Promise<CaptureQueueRecord | null> {
    const db = await this.getDb();
    return new Promise<CaptureQueueRecord | null>((resolve, reject) => {
      try {
        const transaction = db.transaction([CAPTURE_STORE_NAME], 'readonly');
        const store = transaction.objectStore(CAPTURE_STORE_NAME);
        const request = store.get(id);

        request.onsuccess = () => {
          resolve(request.result ?? null);
        };
        request.onerror = () => {
          reject(
            new StoragePreservationError(
              'Error al consultar el registro en la cola local.',
              request.error
            )
          );
        };
      } catch (err) {
        reject(
          new StoragePreservationError(
            'Error al iniciar transacción de lectura.',
            err
          )
        );
      }
    });
  }

  override async getPendingForBusiness(
    businessId: string
  ): Promise<readonly CaptureQueueRecord[]> {
    const all = await this.getAllForBusiness(businessId);
    return all
      .filter((rec) => rec.stage !== 'SYNCED')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  override async getAllForBusiness(
    businessId: string,
    limit?: number
  ): Promise<readonly CaptureQueueRecord[]> {
    const db = await this.getDb();
    return new Promise<readonly CaptureQueueRecord[]>((resolve, reject) => {
      try {
        const transaction = db.transaction([CAPTURE_STORE_NAME], 'readonly');
        const store = transaction.objectStore(CAPTURE_STORE_NAME);
        const index = store.index('by_business');
        const request = index.getAll(IDBKeyRange.only(businessId));

        request.onsuccess = () => {
          const results = (request.result as CaptureQueueRecord[]) || [];
          // Sort newest first
          results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          if (limit && limit > 0) {
            resolve(results.slice(0, limit));
          } else {
            resolve(results);
          }
        };
        request.onerror = () => {
          reject(
            new StoragePreservationError(
              'Error al listar capturas del negocio.',
              request.error
            )
          );
        };
      } catch (err) {
        reject(
          new StoragePreservationError(
            'Error al iniciar consulta de capturas.',
            err
          )
        );
      }
    });
  }

  override async countPendingForBusiness(businessId: string): Promise<number> {
    const pending = await this.getPendingForBusiness(businessId);
    return pending.length;
  }

  override async delete(id: string, businessId: string): Promise<void> {
    const item = await this.getById(id);
    if (!item) return;

    if (item.businessId !== businessId) {
      throw new StoragePreservationError(
        'Violación de seguridad: No puedes eliminar una captura perteneciente a otro negocio.'
      );
    }

    // Invariant: NEVER remove sole evidence copy until remote evidence finalization is durably acknowledged
    if (item.stage !== 'SYNCED') {
      throw new StoragePreservationError(
        'Operación bloqueada: No se puede eliminar una captura que aún no ha sido sincronizada y confirmada por el servidor.'
      );
    }

    const db = await this.getDb();
    return new Promise<void>((resolve, reject) => {
      try {
        const transaction = db.transaction([CAPTURE_STORE_NAME], 'readwrite');
        const store = transaction.objectStore(CAPTURE_STORE_NAME);
        const request = store.delete(id);

        request.onsuccess = () => resolve();
        request.onerror = () =>
          reject(
            new StoragePreservationError(
              'Error al eliminar captura sincronizada.',
              request.error
            )
          );
      } catch (err) {
        reject(
          new StoragePreservationError(
            'Error al iniciar transacción de eliminación.',
            err
          )
        );
      }
    });
  }

  override async cleanupSynced(
    businessId: string,
    olderThanMs: number = 7 * 24 * 60 * 60 * 1000
  ): Promise<number> {
    const all = await this.getAllForBusiness(businessId);
    const now = Date.now();
    const toDelete = all.filter((rec) => {
      if (rec.stage !== 'SYNCED') return false;
      const syncTime = rec.syncedAt ? new Date(rec.syncedAt).getTime() : 0;
      return syncTime > 0 && now - syncTime > olderThanMs;
    });

    let deletedCount = 0;
    for (const item of toDelete) {
      try {
        await this.delete(item.id, businessId);
        deletedCount++;
      } catch {
        // Continue cleaning other eligible items
      }
    }

    return deletedCount;
  }
}
