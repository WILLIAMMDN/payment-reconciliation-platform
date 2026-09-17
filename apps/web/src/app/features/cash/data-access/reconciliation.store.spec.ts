import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { signal } from '@angular/core';

import { ReconciliationStore } from './reconciliation.store';
import { ReconciliationApiService } from './reconciliation-api.service';
import { ConnectivityService } from '../../../core/connectivity/connectivity.service';
import {
  AnomalyResolutionResponse,
  ReconciliationAnomalyRead,
  ReconciliationRunRead,
  ShiftAnomaliesRead,
} from './reconciliation-http.models';

describe('ReconciliationStore', () => {
  let store: ReconciliationStore;
  let mockApi: {
    runReconciliation: ReturnType<typeof vi.fn>;
    getLatestReconciliation: ReturnType<typeof vi.fn>;
    getShiftAnomalies: ReturnType<typeof vi.fn>;
    resolveAnomaly: ReturnType<typeof vi.fn>;
  };
  let isOnlineSignal: ReturnType<typeof signal<boolean>>;

  const shiftId = 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22';

  const mockRun: ReconciliationRunRead = {
    id: 'run-1',
    business_id: 'biz-1',
    shift_id: shiftId,
    status: 'COMPLETED',
    started_at: '2026-09-10T20:00:00Z',
    completed_at: '2026-09-10T20:00:01Z',
    created_by_user_id: 'user-1',
    created_at: '2026-09-10T20:00:01Z',
    summary: {
      total_open_anomalies: 1,
      counts_by_type: {
        SALE_WITHOUT_PAYMENT: 1,
        PAYMENT_AMOUNT_MISMATCH: 0,
        PAYMENT_WITHOUT_SALE: 0,
        POSSIBLE_DUPLICATE_PAYMENT: 0,
        CONFIRMED_DUPLICATE_PAYMENT: 0,
        DECLARED_METHOD_MISMATCH: 0,
      },
      cash_close_difference: '0.0000',
    },
  };

  const mockAnomalies: ShiftAnomaliesRead = {
    reconciliation_run_id: 'run-1',
    shift_id: shiftId,
    summary: mockRun.summary,
    anomalies: [
      {
        id: 'anom-1',
        type: 'SALE_WITHOUT_PAYMENT',
        status: 'OPEN',
        sale_id: 'sale-1',
        payment_id: null,
        related_payment_id: null,
        expected_amount: '100.0000',
        observed_amount: '0.0000',
        currency: 'PEN',
        details: { reason_code: 'NO_PAYMENT_ALLOCATION' },
        created_at: '2026-09-10T20:00:01Z',
      },
    ],
  };

  beforeEach(() => {
    isOnlineSignal = signal<boolean>(true);

    mockApi = {
      runReconciliation: vi.fn(),
      getLatestReconciliation: vi.fn(),
      getShiftAnomalies: vi.fn(),
      resolveAnomaly: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        ReconciliationStore,
        { provide: ReconciliationApiService, useValue: mockApi },
        {
          provide: ConnectivityService,
          useValue: {
            isOnline: isOnlineSignal.asReadonly(),
          },
        },
      ],
    });

    store = TestBed.inject(ReconciliationStore);
  });

  it('initializes with idle state', () => {
    expect(store.runState()).toBe('idle');
    expect(store.anomaliesState()).toBe('idle');
    expect(store.latestRun()).toBeNull();
    expect(store.anomalies()).toEqual([]);
  });

  it('loads latest reconciliation snapshot successfully', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomalies));

    await store.loadSnapshot(shiftId);

    expect(store.runState()).toBe('success');
    expect(store.anomaliesState()).toBe('success');
    expect(store.latestRun()).toEqual(mockRun);
    expect(store.anomalies().length).toBe(1);
    expect(store.totalAnomaliesCount()).toBe(1);
    expect(store.hasCompletedRun()).toBe(true);
  });

  it('handles reconciliation_not_found (404) gracefully as normal not-found state', async () => {
    const error404 = new HttpErrorResponse({
      error: { detail: 'reconciliation_not_found' },
      status: 404,
      statusText: 'Not Found',
    });
    mockApi.getLatestReconciliation.mockReturnValue(throwError(() => error404));

    await store.loadSnapshot(shiftId);

    expect(store.runState()).toBe('not-found');
    expect(store.anomaliesState()).toBe('not-found');
    expect(store.latestRun()).toBeNull();
    expect(store.anomalies()).toEqual([]);
    expect(store.loadError()).toBeNull();
    expect(store.hasCompletedRun()).toBe(false);
  });

  it('handles shift_not_found (404) as error state with specific code', async () => {
    const error404 = new HttpErrorResponse({
      error: { detail: 'shift_not_found' },
      status: 404,
      statusText: 'Not Found',
    });
    mockApi.getLatestReconciliation.mockReturnValue(throwError(() => error404));

    await store.loadLatestReconciliation(shiftId);

    expect(store.runState()).toBe('error');
    expect(store.errorCode()).toBe('shift_not_found');
    expect(store.loadError()).toContain('No se encontró el turno');
  });

  it('handles 403 access error gracefully', async () => {
    const error403 = new HttpErrorResponse({
      error: { detail: 'permission_denied' },
      status: 403,
      statusText: 'Forbidden',
    });
    mockApi.getLatestReconciliation.mockReturnValue(throwError(() => error403));

    await store.loadLatestReconciliation(shiftId);

    expect(store.runState()).toBe('error');
    expect(store.errorCode()).toBe('permission_denied');
    expect(store.loadError()).toContain('permisos');
  });

  it('executes reconciliation command and updates snapshot', async () => {
    mockApi.runReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomalies));

    const result = await store.executeReconciliation(shiftId);

    expect(result).toEqual(mockRun);
    expect(store.runState()).toBe('success');
    expect(store.latestRun()).toEqual(mockRun);
    expect(store.anomalies().length).toBe(1);
    expect(mockApi.runReconciliation).toHaveBeenCalledTimes(1);
    expect(store.getIdempotencyKeyForTest()).toBeNull(); // Cleared on success
  });

  // Test A: POST timeout, user retries normal submit => SAME Idempotency-Key
  it('preserves same Idempotency-Key on retry of failed command without caller flag (Test A)', async () => {
    mockApi.runReconciliation.mockReturnValueOnce(throwError(() => new Error('Connection timeout')));

    await expect(store.executeReconciliation(shiftId)).rejects.toThrow();

    const firstCallKey = mockApi.runReconciliation.mock.calls[0][1];
    expect(firstCallKey).toBeTruthy();
    expect(store.getIdempotencyKeyForTest()).toBe(firstCallKey);

    // Normal submit (no isRetry parameter!)
    mockApi.runReconciliation.mockReturnValueOnce(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomalies));

    await store.executeReconciliation(shiftId);

    const secondCallKey = mockApi.runReconciliation.mock.calls[1][1];
    expect(secondCallKey).toBe(firstCallKey);
  });

  // Test B: failed command Shift A, new Shift B => NEW key
  it('binds command identity to shiftId and generates new key when switching shifts (Test B)', async () => {
    const shiftA = 'shift-aaa';
    const shiftB = 'shift-bbb';

    mockApi.runReconciliation.mockReturnValueOnce(throwError(() => new Error('Timeout on shift A')));
    await expect(store.executeReconciliation(shiftA)).rejects.toThrow();

    const keyA = mockApi.runReconciliation.mock.calls[0][1];

    // Switch to Shift B
    const runB: ReconciliationRunRead = { ...mockRun, id: 'run-b', shift_id: shiftB };
    mockApi.runReconciliation.mockReturnValueOnce(of(runB));
    mockApi.getShiftAnomalies.mockReturnValueOnce(of({ ...mockAnomalies, shift_id: shiftB, reconciliation_run_id: 'run-b' }));

    await store.executeReconciliation(shiftB);

    const keyB = mockApi.runReconciliation.mock.calls[1][1];
    expect(keyB).not.toBe(keyA);
  });

  // Test C: known successful run, "Analizar nuevamente" => NEW key
  it('generates a new key on rerun after known successful run (Test C)', async () => {
    mockApi.runReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomalies));

    // First run
    await store.executeReconciliation(shiftId);
    const firstCallKey = mockApi.runReconciliation.mock.calls[0][1];

    // Rerun (new command)
    await store.executeReconciliation(shiftId);
    const secondCallKey = mockApi.runReconciliation.mock.calls[1][1];

    expect(firstCallKey).not.toBe(secondCallKey);
  });

  // Test D: POST 201 succeeds, GET anomalies fails => reconciliation remains known successful, NO second POST
  it('keeps reconciliation run as successful when GET anomalies fails after POST 201 (Test D)', async () => {
    mockApi.runReconciliation.mockReturnValueOnce(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValueOnce(throwError(() => new Error('GET anomalies network error')));

    const run = await store.executeReconciliation(shiftId);

    expect(run).toEqual(mockRun);
    expect(store.hasCompletedRun()).toBe(true);
    expect(store.latestRun()).toEqual(mockRun);
    expect(store.runState()).toBe('success');
    expect(store.anomaliesState()).toBe('error');
    expect(store.anomalies()).toEqual([]);
    expect(store.anomaliesError()).toContain('no pudimos cargar los resultados');
    expect(store.submitError()).toBeNull();
    expect(mockApi.runReconciliation).toHaveBeenCalledTimes(1);
  });

  // Test E: retry anomalies load => GET only => no runReconciliation call
  it('retries anomalies load with GET only without re-running POST (Test E)', async () => {
    mockApi.runReconciliation.mockReturnValueOnce(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValueOnce(throwError(() => new Error('GET error')));

    await store.executeReconciliation(shiftId);
    expect(mockApi.runReconciliation).toHaveBeenCalledTimes(1);

    // Retry loadAnomalies (GET only)
    mockApi.getShiftAnomalies.mockReturnValueOnce(of(mockAnomalies));
    await store.loadAnomalies(shiftId);

    expect(store.anomaliesState()).toBe('success');
    expect(store.anomalies().length).toBe(1);
    expect(mockApi.runReconciliation).toHaveBeenCalledTimes(1); // Still 1 call!
  });

  // Test F: previous anomalies exist, new run POST succeeds, GET anomalies fails => previous anomalies NOT shown
  it('clears previous anomalies and does not show them under new run if GET fails (Test F)', async () => {
    // Run 1 succeeds with anomalies
    mockApi.runReconciliation.mockReturnValueOnce(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValueOnce(of(mockAnomalies));
    await store.executeReconciliation(shiftId);
    expect(store.anomalies().length).toBe(1);

    // Run 2: POST succeeds, but GET anomalies fails
    const run2: ReconciliationRunRead = { ...mockRun, id: 'run-2' };
    mockApi.runReconciliation.mockReturnValueOnce(of(run2));
    mockApi.getShiftAnomalies.mockReturnValueOnce(throwError(() => new Error('GET failed for run 2')));

    await store.executeReconciliation(shiftId);

    expect(store.latestRun()?.id).toBe('run-2');
    expect(store.anomalies()).toEqual([]); // Must NOT show run 1 anomalies!
    expect(store.anomaliesState()).toBe('error');
  });

  // Test G: GET anomalies returns reconciliation_run_id != latestRun.id => response rejected
  it('rejects anomalies whose reconciliation_run_id does not match latestRun.id (Test G)', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun)); // mockRun.id === 'run-1'
    mockApi.getShiftAnomalies.mockReturnValue(
      of({
        ...mockAnomalies,
        reconciliation_run_id: 'mismatched-run-id-999',
      })
    );

    await store.loadLatestReconciliation(shiftId);
    await store.loadAnomalies(shiftId);

    expect(store.anomaliesState()).toBe('error');
    expect(store.anomalies()).toEqual([]);
    expect(store.anomaliesError()).toContain('no corresponden al análisis actual');
  });

  // Test I: Business A delayed response, reset / business switch, response resolves => state remains cleared
  it('ignores delayed response from Business A if store was reset (Test I)', async () => {
    const { Subject } = await import('rxjs');
    const delayed$ = new Subject<ReconciliationRunRead>();
    mockApi.getLatestReconciliation.mockReturnValue(delayed$);

    void store.loadLatestReconciliation(shiftId);

    // Simulate business switch / tenant reset
    store.reset();

    // Delayed response from Business A resolves
    delayed$.next(mockRun);
    delayed$.complete();

    expect(store.latestRun()).toBeNull();
    expect(store.anomalies()).toEqual([]);
    expect(store.runState()).toBe('idle');
  });

  // Test I2: Direct stale-response regression for loadAnomalies():
  // start delayed anomalies GET with authoritative latestRun, call reset() (business switch),
  // resolve old response => anomalies remain [], state remains cleared/idle, Business A data cannot repopulate.
  it('ignores delayed loadAnomalies response from Business A if store was reset (Test I2)', async () => {
    const { Subject } = await import('rxjs');
    const delayedAnomalies$ = new Subject<ShiftAnomaliesRead>();
    mockApi.getShiftAnomalies.mockReturnValue(delayedAnomalies$);

    // Set authoritative latestRun for Business A
    store.latestRun.set(mockRun);
    store.runState.set('success');

    // Start in-flight loadAnomalies for Business A
    const loadPromise = store.loadAnomalies(shiftId);
    expect(store.anomaliesState()).toBe('loading');

    // Simulate business switch / tenant reset
    store.reset();
    expect(store.anomaliesState()).toBe('idle');
    expect(store.latestRun()).toBeNull();
    expect(store.anomalies()).toEqual([]);

    // Delayed response from Business A resolves late
    delayedAnomalies$.next(mockAnomalies);
    delayedAnomalies$.complete();
    await loadPromise;

    // Assert Business A data did NOT repopulate and state remains idle
    expect(store.anomalies()).toEqual([]);
    expect(store.anomaliesState()).toBe('idle');
    expect(store.latestRun()).toBeNull();
  });

  // Test J: Shift A response arrives after Shift B request => Shift A ignored
  it('ignores Shift A response arriving after Shift B request was issued (Test J)', async () => {
    const { Subject } = await import('rxjs');
    const shiftA = 'shift-aaa';
    const shiftB = 'shift-bbb';

    const delayedA$ = new Subject<ReconciliationRunRead>();
    const runB: ReconciliationRunRead = { ...mockRun, id: 'run-b', shift_id: shiftB };

    mockApi.getLatestReconciliation.mockImplementation((id: string) => {
      if (id === shiftA) return delayedA$;
      return of(runB);
    });

    void store.loadLatestReconciliation(shiftA);
    await store.loadLatestReconciliation(shiftB);

    expect(store.latestRun()?.shift_id).toBe(shiftB);

    // Old Shift A resolves late
    delayedA$.next({ ...mockRun, id: 'run-a', shift_id: shiftA });
    delayedA$.complete();

    expect(store.latestRun()?.shift_id).toBe(shiftB);
  });

  it('blocks POST execution when offline and does not call API', async () => {
    isOnlineSignal.set(false);

    await expect(store.executeReconciliation(shiftId)).rejects.toThrow('Sin conexión');

    expect(mockApi.runReconciliation).not.toHaveBeenCalled();
    expect(store.submitError()).toContain('Sin conexión');
  });

  it('resets all state on reset()', () => {
    store.latestRun.set(mockRun);
    store.anomalies.set(mockAnomalies.anomalies);
    store.runState.set('success');

    store.reset();

    expect(store.runState()).toBe('idle');
    expect(store.latestRun()).toBeNull();
    expect(store.anomalies()).toEqual([]);
  });

  describe('resolveAnomaly', () => {
    const anomalyId = 'anom-1';
    const validReason = 'Comprobante bancario verificado manualmente';

    beforeEach(() => {
      store.currentShiftId.set(shiftId);
      store.latestRun.set(mockRun);
      store.anomalies.set(mockAnomalies.anomalies);
    });

    it('rejects reasons shorter than 3 characters without calling API', async () => {
      const ok = await store.resolveAnomaly(shiftId, anomalyId, 'ab');

      expect(ok).toBe(false);
      expect(mockApi.resolveAnomaly).not.toHaveBeenCalled();
      expect(store.resolutionError()).toBe('El motivo debe tener entre 3 y 500 caracteres.');
    });

    it('rejects reasons longer than 500 characters without calling API', async () => {
      const longReason = 'a'.repeat(501);
      const ok = await store.resolveAnomaly(shiftId, anomalyId, longReason);

      expect(ok).toBe(false);
      expect(mockApi.resolveAnomaly).not.toHaveBeenCalled();
      expect(store.resolutionError()).toBe('El motivo debe tener entre 3 y 500 caracteres.');
    });

    it('rejects when offline without calling API', async () => {
      isOnlineSignal.set(false);

      const ok = await store.resolveAnomaly(shiftId, anomalyId, validReason);

      expect(ok).toBe(false);
      expect(mockApi.resolveAnomaly).not.toHaveBeenCalled();
      expect(store.resolutionError()).toContain('Sin conexión');
    });

    it('resolves anomaly successfully with backend AnomalyResolutionResponse, hydrates resolution, and decrements open count and counts_by_type', async () => {
      const mockResolutionResponse: AnomalyResolutionResponse = {
        id: 'res-99',
        business_id: 'biz-1',
        shift_id: shiftId,
        reconciliation_run_id: 'run-1',
        anomaly_id: anomalyId,
        resolved_by_user_id: 'user-1',
        reason: validReason,
        resolved_at: '2026-09-16T23:00:00Z',
        created_at: '2026-09-16T23:00:00Z',
      };

      mockApi.resolveAnomaly.mockReturnValue(of(mockResolutionResponse));

      const ok = await store.resolveAnomaly(shiftId, anomalyId, validReason);

      expect(ok).toBe(true);
      expect(mockApi.resolveAnomaly).toHaveBeenCalledWith(
        shiftId,
        anomalyId,
        { reason: validReason },
        expect.any(String)
      );

      const updated = store.anomalies().find((a) => a.id === anomalyId);
      expect(updated?.status).toBe('RESOLVED');
      expect(updated?.resolution).toEqual({
        id: 'res-99',
        reason: validReason,
        resolved_by_user_id: 'user-1',
        resolved_at: '2026-09-16T23:00:00Z',
      });

      // Immediate summary consistency: both total and counts_by_type are decremented
      expect(store.latestRun()?.summary.total_open_anomalies).toBe(0);
      expect(store.latestRun()?.summary.counts_by_type.SALE_WITHOUT_PAYMENT).toBe(0);
      expect(store.resolutionError()).toBeNull();
      expect(store.getActiveResolutionIdempotencyKeyForTest()).toBeNull();
    });

    it('maintains immediate summary consistency between total_open_anomalies and counts_by_type across multiple types', async () => {
      // Setup run with 3 open anomalies (2 SALE_WITHOUT_PAYMENT, 1 PAYMENT_AMOUNT_MISMATCH)
      const multiTypeRun: ReconciliationRunRead = {
        ...mockRun,
        summary: {
          total_open_anomalies: 3,
          counts_by_type: {
            SALE_WITHOUT_PAYMENT: 2,
            PAYMENT_AMOUNT_MISMATCH: 1,
            PAYMENT_WITHOUT_SALE: 0,
            POSSIBLE_DUPLICATE_PAYMENT: 0,
            CONFIRMED_DUPLICATE_PAYMENT: 0,
            DECLARED_METHOD_MISMATCH: 0,
          },
          cash_close_difference: '0.0000',
        },
      };

      const targetAnomalyId = 'anom-mismatch-99';
      const multiAnomalies: ReconciliationAnomalyRead[] = [
        ...mockAnomalies.anomalies,
        {
          id: targetAnomalyId,
          type: 'PAYMENT_AMOUNT_MISMATCH',
          status: 'OPEN',
          sale_id: null,
          payment_id: 'p-1',
          related_payment_id: null,
          expected_amount: '50.0000',
          observed_amount: '40.0000',
          currency: 'PEN',
          details: {},
          created_at: '2026-09-10T20:00:01Z',
        },
      ];

      store.latestRun.set(multiTypeRun);
      store.anomalies.set(multiAnomalies);

      const mockResolutionResponse: AnomalyResolutionResponse = {
        id: 'res-mismatch-1',
        business_id: 'biz-1',
        shift_id: shiftId,
        reconciliation_run_id: 'run-1',
        anomaly_id: targetAnomalyId,
        resolved_by_user_id: 'user-1',
        reason: validReason,
        resolved_at: '2026-09-16T23:00:00Z',
        created_at: '2026-09-16T23:00:00Z',
      };

      mockApi.resolveAnomaly.mockReturnValue(of(mockResolutionResponse));

      const ok = await store.resolveAnomaly(shiftId, targetAnomalyId, validReason);

      expect(ok).toBe(true);

      // Verify immediate consistency: total is 2, PAYMENT_AMOUNT_MISMATCH decremented to 0, SALE_WITHOUT_PAYMENT remains 2
      const summary = store.latestRun()?.summary;
      expect(summary?.total_open_anomalies).toBe(2);
      expect(summary?.counts_by_type.PAYMENT_AMOUNT_MISMATCH).toBe(0);
      expect(summary?.counts_by_type.SALE_WITHOUT_PAYMENT).toBe(2);

      // Sum of counts_by_type strictly matches total_open_anomalies
      const sumOfCounts = Object.values(summary?.counts_by_type ?? {}).reduce((a, b) => a + b, 0);
      expect(sumOfCounts).toBe(summary?.total_open_anomalies);
    });

    it('reuses the exact same idempotency key across ambiguous retries with same reason', async () => {
      const ambiguousError = new HttpErrorResponse({
        error: { detail: 'Internal Server Error' },
        status: 500,
        statusText: 'Server Error',
      });

      mockApi.resolveAnomaly.mockReturnValue(throwError(() => ambiguousError));

      // First attempt fails with 500
      const firstOk = await store.resolveAnomaly(shiftId, anomalyId, validReason);
      expect(firstOk).toBe(false);
      const firstKey = store.getActiveResolutionIdempotencyKeyForTest();
      expect(firstKey).toBeTruthy();
      expect(mockApi.resolveAnomaly).toHaveBeenCalledTimes(1);

      // Retry attempt with the SAME reason
      const secondOk = await store.resolveAnomaly(shiftId, anomalyId, validReason);
      expect(secondOk).toBe(false);
      const secondKey = store.getActiveResolutionIdempotencyKeyForTest();
      expect(secondKey).toBe(firstKey);
      expect(mockApi.resolveAnomaly).toHaveBeenCalledTimes(2);
      expect(mockApi.resolveAnomaly.mock.calls[1][3]).toBe(firstKey);
    });

    it('generates a new idempotency key when resolution reason changes', async () => {
      const ambiguousError = new HttpErrorResponse({
        error: { detail: 'Internal Server Error' },
        status: 500,
        statusText: 'Server Error',
      });

      mockApi.resolveAnomaly.mockReturnValue(throwError(() => ambiguousError));

      await store.resolveAnomaly(shiftId, anomalyId, validReason);
      const firstKey = store.getActiveResolutionIdempotencyKeyForTest();

      // Change reason -> new logical intent -> new key
      const newReason = 'Otro motivo diferente para resolver';
      await store.resolveAnomaly(shiftId, anomalyId, newReason);
      const secondKey = store.getActiveResolutionIdempotencyKeyForTest();

      expect(secondKey).not.toBe(firstKey);
    });

    it('handles 409 anomaly_already_resolved by reloading authoritative state without fabricating fake status', async () => {
      const errorResponse = new HttpErrorResponse({
        error: {
          type: 'https://api.qadra.pe/errors/anomaly_already_resolved',
          title: 'Conflict',
          status: 409,
          detail: 'Reconciliation anomaly has already been resolved.',
          instance: `/api/v1/shifts/${shiftId}/anomalies/${anomalyId}/resolve`,
          request_id: 'req-conflict-1',
          application_code: 'anomaly_already_resolved',
        },
        status: 409,
        statusText: 'Conflict',
      });

      mockApi.resolveAnomaly.mockReturnValue(throwError(() => errorResponse));

      const authoritativeServerAnomalies: ShiftAnomaliesRead = {
        reconciliation_run_id: 'run-1',
        shift_id: shiftId,
        summary: {
          ...mockRun.summary,
          total_open_anomalies: 0,
        },
        anomalies: [
          {
            ...mockAnomalies.anomalies[0],
            status: 'RESOLVED',
            resolution: {
              id: 'res-authoritative-1',
              reason: 'Resuelto por otro supervisor en su sesión',
              resolved_by_user_id: 'user-other',
              resolved_at: '2026-09-16T22:50:00Z',
            },
          },
        ],
      };

      mockApi.getShiftAnomalies.mockReturnValue(of(authoritativeServerAnomalies));
      mockApi.getLatestReconciliation.mockReturnValue(
        of({
          ...mockRun,
          summary: {
            ...mockRun.summary,
            total_open_anomalies: 0,
          },
        })
      );

      const ok = await store.resolveAnomaly(shiftId, anomalyId, validReason);

      expect(ok).toBe(false);
      expect(store.resolutionError()).toBe('Esta situación ya fue resuelta anteriormente.');
      // Authoritative reload was invoked
      expect(mockApi.getShiftAnomalies).toHaveBeenCalledWith(shiftId);
      expect(mockApi.getLatestReconciliation).toHaveBeenCalledWith(shiftId);
      // Store state reflects authoritative server payload, not fake local mutation
      const refreshedAnomaly = store.anomalies().find((a) => a.id === anomalyId);
      expect(refreshedAnomaly?.status).toBe('RESOLVED');
      expect(refreshedAnomaly?.resolution?.reason).toBe('Resuelto por otro supervisor en su sesión');
      expect(store.getActiveResolutionIdempotencyKeyForTest()).toBeNull();
    });

    it('handles 409 idempotency_conflict without mislabeling as already resolved or triggering authoritative reload', async () => {
      const errorResponse = new HttpErrorResponse({
        error: {
          type: 'https://api.qadra.pe/errors/idempotency_conflict',
          title: 'Conflict',
          status: 409,
          detail: 'Idempotency key has already been used for another request.',
          instance: `/api/v1/shifts/${shiftId}/anomalies/${anomalyId}/resolve`,
          request_id: 'req-conflict-idem',
          application_code: 'idempotency_conflict',
        },
        status: 409,
        statusText: 'Conflict',
      });

      mockApi.resolveAnomaly.mockReturnValue(throwError(() => errorResponse));

      const ok = await store.resolveAnomaly(shiftId, anomalyId, validReason);

      expect(ok).toBe(false);
      // Must NOT be mislabeled as "Esta situación ya fue resuelta anteriormente."
      expect(store.resolutionError()).not.toBe('Esta situación ya fue resuelta anteriormente.');
      expect(store.resolutionError()).toBe(
        'La clave de reintento (Idempotency-Key) ya fue utilizada para otra operación.'
      );
      // Must NOT reload authoritative state as if already resolved
      expect(mockApi.getShiftAnomalies).not.toHaveBeenCalled();
      expect(mockApi.getLatestReconciliation).not.toHaveBeenCalled();
      // Active command is cleared so a fresh key can be issued on retry
      expect(store.getActiveResolutionIdempotencyKeyForTest()).toBeNull();
    });

    it('handles 403 permission_denied with informative message and clears active command', async () => {
      const errorResponse = new HttpErrorResponse({
        error: { application_code: 'permission_denied', detail: 'Permission denied' },
        status: 403,
        statusText: 'Forbidden',
      });

      mockApi.resolveAnomaly.mockReturnValue(throwError(() => errorResponse));

      const ok = await store.resolveAnomaly(shiftId, anomalyId, validReason);

      expect(ok).toBe(false);
      expect(store.resolutionError()).toBe('No tienes permisos suficientes para resolver situaciones.');
      expect(store.getActiveResolutionIdempotencyKeyForTest()).toBeNull();
    });

    it('handles 404 anomaly_not_found with informative message and clears active command', async () => {
      const errorResponse = new HttpErrorResponse({
        error: { application_code: 'anomaly_not_found', detail: 'Not found' },
        status: 404,
        statusText: 'Not Found',
      });

      mockApi.resolveAnomaly.mockReturnValue(throwError(() => errorResponse));

      const ok = await store.resolveAnomaly(shiftId, anomalyId, validReason);

      expect(ok).toBe(false);
      expect(store.resolutionError()).toBe('No se encontró la situación a resolver.');
      expect(store.getActiveResolutionIdempotencyKeyForTest()).toBeNull();
    });
  });
});
