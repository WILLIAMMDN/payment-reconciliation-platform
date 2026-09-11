import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ReconciliationApiService } from './reconciliation-api.service';
import {
  ReconciliationAnomalyRead,
  ReconciliationRunRead,
} from './reconciliation-http.models';
import { ConnectivityService } from '../../../core/connectivity/connectivity.service';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';
import { getApiErrorMessage } from '../../../core/errors/api-error-mapper';

export type ReconciliationLoadState = 'idle' | 'loading' | 'success' | 'not-found' | 'error';

@Injectable({
  providedIn: 'root',
})
export class ReconciliationStore {
  private readonly api = inject(ReconciliationApiService);
  private readonly connectivity = inject(ConnectivityService);

  readonly isOnline = this.connectivity.isOnline;

  // Reactive state signals
  readonly runState = signal<ReconciliationLoadState>('idle');
  readonly anomaliesState = signal<ReconciliationLoadState>('idle');
  readonly latestRun = signal<ReconciliationRunRead | null>(null);
  readonly anomalies = signal<readonly ReconciliationAnomalyRead[]>([]);
  readonly isSubmitting = signal<boolean>(false);
  readonly submitError = signal<string | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly errorCode = signal<string | null>(null);

  // Active shift context tracking
  readonly currentShiftId = signal<string | null>(null);

  // Idempotency tracking: stable key for retry of same logical command
  private activeIdempotencyKey: string | null = null;

  // Computed views
  readonly hasCompletedRun = computed(() => {
    const run = this.latestRun();
    return run !== null && run.status === 'COMPLETED';
  });

  readonly totalAnomaliesCount = computed(() => {
    return this.latestRun()?.summary.total_open_anomalies ?? this.anomalies().length;
  });

  readonly cashCloseDifference = computed(() => {
    return this.latestRun()?.summary.cash_close_difference ?? null;
  });

  readonly snapshotCompletedAt = computed(() => {
    return this.latestRun()?.completed_at ?? this.latestRun()?.created_at ?? null;
  });

  getIdempotencyKeyForTest(): string | null {
    return this.activeIdempotencyKey;
  }

  /**
   * Resets all in-memory reconciliation state and keys.
   * INVARIANT: Clears cross-tenant data when switching businesses.
   */
  reset(): void {
    this.runState.set('idle');
    this.anomaliesState.set('idle');
    this.latestRun.set(null);
    this.anomalies.set([]);
    this.isSubmitting.set(false);
    this.submitError.set(null);
    this.loadError.set(null);
    this.errorCode.set(null);
    this.currentShiftId.set(null);
    this.activeIdempotencyKey = null;
  }

  /**
   * Load latest completed reconciliation run for a given shift.
   * Treats 404 reconciliation_not_found as a normal 'not-found' empty state.
   */
  async loadLatestReconciliation(shiftId: string): Promise<void> {
    this.currentShiftId.set(shiftId);
    this.runState.set('loading');
    this.loadError.set(null);
    this.errorCode.set(null);

    try {
      const run = await firstValueFrom(this.api.getLatestReconciliation(shiftId));
      this.latestRun.set(run);
      this.runState.set('success');
    } catch (err: unknown) {
      const httpErr = err as { status?: number; error?: { detail?: string } };
      if (httpErr?.status === 404) {
        const detail = httpErr.error?.detail ?? '';
        if (detail === 'reconciliation_not_found') {
          this.runState.set('not-found');
          this.latestRun.set(null);
          return;
        }
        if (detail === 'shift_not_found') {
          this.runState.set('error');
          this.errorCode.set('shift_not_found');
          this.loadError.set('No se encontró el turno de caja especificado.');
          return;
        }
      }
      if (httpErr?.status === 403) {
        this.runState.set('error');
        this.errorCode.set('permission_denied');
        this.loadError.set('No tienes permisos suficientes para ver la conciliación de este turno.');
        return;
      }

      this.runState.set('error');
      const msg = getApiErrorMessage(err, 'Error al consultar la conciliación del turno.');
      this.loadError.set(msg);
    }
  }

  /**
   * Load anomalies for the latest completed reconciliation run.
   * Treats 404 reconciliation_not_found as normal 'not-found'.
   */
  async loadAnomalies(shiftId: string): Promise<void> {
    this.anomaliesState.set('loading');

    try {
      const res = await firstValueFrom(this.api.getShiftAnomalies(shiftId));
      this.anomalies.set(res.anomalies);
      this.anomaliesState.set('success');
    } catch (err: unknown) {
      const httpErr = err as { status?: number; error?: { detail?: string } };
      if (httpErr?.status === 404) {
        const detail = httpErr.error?.detail ?? '';
        if (detail === 'reconciliation_not_found') {
          this.anomaliesState.set('not-found');
          this.anomalies.set([]);
          return;
        }
      }
      this.anomaliesState.set('error');
    }
  }

  /**
   * Combined loader for shift reconciliation snapshot.
   */
  async loadSnapshot(shiftId: string): Promise<void> {
    await this.loadLatestReconciliation(shiftId);
    if (this.runState() === 'success') {
      await this.loadAnomalies(shiftId);
    } else if (this.runState() === 'not-found') {
      this.anomalies.set([]);
      this.anomaliesState.set('not-found');
    }
  }

  /**
   * Run atomic shift reconciliation snapshot.
   * Enforces offline block.
   * Manages idempotency key:
   * - Retrying the same failed attempt reuses activeIdempotencyKey.
   * - A new run or rerun ("Analizar nuevamente") generates a new key.
   */
  async executeReconciliation(shiftId: string, isRetry: boolean = false): Promise<ReconciliationRunRead> {
    if (!this.connectivity.isOnline()) {
      const offlineMsg = 'Sin conexión. Para analizar operaciones necesitas estar en línea.';
      this.submitError.set(offlineMsg);
      throw new Error(offlineMsg);
    }

    let key: string;
    if (isRetry && this.activeIdempotencyKey) {
      key = this.activeIdempotencyKey;
    } else {
      key = generateIdempotencyKey();
      this.activeIdempotencyKey = key;
    }

    this.isSubmitting.set(true);
    this.submitError.set(null);

    try {
      const run = await firstValueFrom(this.api.runReconciliation(shiftId, key));
      this.latestRun.set(run);
      this.runState.set('success');
      this.activeIdempotencyKey = null; // Cleared on known successful response

      // Load resulting anomalies snapshot
      await this.loadAnomalies(shiftId);
      return run;
    } catch (err: unknown) {
      // On failure / timeout: keep activeIdempotencyKey intact for same logical retry
      const msg = getApiErrorMessage(err, 'Error al ejecutar la conciliación del turno.');
      this.submitError.set(msg);
      throw err;
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
