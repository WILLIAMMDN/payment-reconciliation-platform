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

interface ActiveShiftCommand {
  readonly shiftId: string;
  readonly idempotencyKey: string;
}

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
  readonly anomaliesError = signal<string | null>(null);
  readonly errorCode = signal<string | null>(null);

  // Active shift context tracking
  readonly currentShiftId = signal<string | null>(null);

  // Automatic idempotency tracking bound to shift
  private activeCommand: ActiveShiftCommand | null = null;

  // Request epoch / generation counter to prevent race conditions & tenant leakage
  private requestEpoch = 0;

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
    return this.activeCommand?.idempotencyKey ?? null;
  }

  /**
   * Resets all in-memory reconciliation state and keys.
   * INVARIANT: Clears cross-tenant data when switching businesses.
   * Increments request epoch so any in-flight requests from previous business/shift are ignored.
   */
  reset(): void {
    this.requestEpoch++;
    this.activeCommand = null;
    this.currentShiftId.set(null);
    this.runState.set('idle');
    this.anomaliesState.set('idle');
    this.latestRun.set(null);
    this.anomalies.set([]);
    this.isSubmitting.set(false);
    this.submitError.set(null);
    this.loadError.set(null);
    this.anomaliesError.set(null);
    this.errorCode.set(null);
  }

  /**
   * Load latest completed reconciliation run for a given shift.
   * Treats 404 reconciliation_not_found as a normal 'not-found' empty state.
   */
  async loadLatestReconciliation(shiftId: string): Promise<void> {
    const epoch = ++this.requestEpoch;
    this.currentShiftId.set(shiftId);
    this.runState.set('loading');
    this.loadError.set(null);
    this.errorCode.set(null);

    try {
      const run = await firstValueFrom(this.api.getLatestReconciliation(shiftId));
      if (this.requestEpoch !== epoch || this.currentShiftId() !== shiftId) {
        return;
      }
      this.latestRun.set(run);
      this.runState.set('success');
    } catch (err: unknown) {
      if (this.requestEpoch !== epoch || this.currentShiftId() !== shiftId) {
        return;
      }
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
   * INVARIANT: Never mixes anomalies with an outdated or mismatched reconciliation_run_id.
   */
  async loadAnomalies(shiftId: string): Promise<void> {
    const epoch = ++this.requestEpoch;
    this.currentShiftId.set(shiftId);
    this.anomaliesState.set('loading');
    this.anomaliesError.set(null);

    try {
      const res = await firstValueFrom(this.api.getShiftAnomalies(shiftId));
      if (this.requestEpoch !== epoch || this.currentShiftId() !== shiftId) {
        return;
      }

      // Verify that anomalies belong to the authoritative current run
      const currentRun = this.latestRun();
      if (currentRun && res.reconciliation_run_id !== currentRun.id) {
        this.anomalies.set([]);
        this.anomaliesState.set('error');
        this.anomaliesError.set('Los resultados recibidos no corresponden al análisis actual.');
        return;
      }

      this.anomalies.set(res.anomalies);
      this.anomaliesState.set('success');
    } catch (err: unknown) {
      if (this.requestEpoch !== epoch || this.currentShiftId() !== shiftId) {
        return;
      }
      const httpErr = err as { status?: number; error?: { detail?: string } };
      if (httpErr?.status === 404) {
        const detail = httpErr.error?.detail ?? '';
        if (detail === 'reconciliation_not_found') {
          this.anomaliesState.set('not-found');
          this.anomalies.set([]);
          return;
        }
      }
      this.anomalies.set([]);
      this.anomaliesState.set('error');
      this.anomaliesError.set('No pudimos cargar las situaciones detectadas.');
    }
  }

  /**
   * Combined loader for shift reconciliation snapshot.
   */
  async loadSnapshot(shiftId: string): Promise<void> {
    this.currentShiftId.set(shiftId);
    await this.loadLatestReconciliation(shiftId);
    if (this.currentShiftId() !== shiftId) {
      return;
    }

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
   * Automatic Command Identity:
   * - If an active command for the SAME shift is pending/failed: reuse same Idempotency-Key.
   * - If shift changes or previous run completed known 201: generate fresh key.
   * Phase separation:
   * - Phase A: POST /shifts/{id}/reconciliation
   * - Phase B: GET /shifts/{id}/reconciliation/anomalies
   * POST 201 success does NOT fail if GET anomalies fails later.
   */
  async executeReconciliation(shiftId: string): Promise<ReconciliationRunRead> {
    if (!this.connectivity.isOnline()) {
      const offlineMsg = 'Sin conexión. Para analizar operaciones necesitas estar en línea.';
      this.submitError.set(offlineMsg);
      throw new Error(offlineMsg);
    }

    this.currentShiftId.set(shiftId);

    // Automatic command identity: reuse same key if pending/failed for SAME shift
    let key: string;
    if (this.activeCommand && this.activeCommand.shiftId === shiftId) {
      key = this.activeCommand.idempotencyKey;
    } else {
      key = generateIdempotencyKey();
      this.activeCommand = { shiftId, idempotencyKey: key };
    }

    const epoch = ++this.requestEpoch;
    this.isSubmitting.set(true);
    this.submitError.set(null);

    let run: ReconciliationRunRead;
    try {
      run = await firstValueFrom(this.api.runReconciliation(shiftId, key));
    } catch (err: unknown) {
      if (this.requestEpoch !== epoch || this.currentShiftId() !== shiftId) {
        throw err;
      }
      const msg = getApiErrorMessage(err, 'Error al ejecutar la conciliación del turno.');
      this.submitError.set(msg);
      throw err;
    } finally {
      if (this.requestEpoch === epoch) {
        this.isSubmitting.set(false);
      }
    }

    if (this.requestEpoch !== epoch || this.currentShiftId() !== shiftId) {
      return run;
    }

    // Phase A Succeeded: Reconciliation run is known created!
    this.activeCommand = null; // Command completed successfully
    this.latestRun.set(run);
    this.runState.set('success');

    // INVARIANT: Clear Run N-1 anomalies before loading Run N
    this.anomalies.set([]);
    this.anomaliesState.set('loading');
    this.anomaliesError.set(null);

    // Phase B: Load resulting anomalies snapshot (failure in Phase B does NOT revert Phase A)
    try {
      await this.loadAnomalies(shiftId);
      if (this.anomaliesState() === 'error') {
        this.anomaliesError.set('El análisis se completó, pero no pudimos cargar los resultados.');
      }
    } catch {
      this.anomaliesState.set('error');
      this.anomaliesError.set('El análisis se completó, pero no pudimos cargar los resultados.');
    }

    return run;
  }
}
