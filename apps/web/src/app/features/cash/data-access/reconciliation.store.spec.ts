import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { signal } from '@angular/core';

import { ReconciliationStore } from './reconciliation.store';
import { ReconciliationApiService } from './reconciliation-api.service';
import { ConnectivityService } from '../../../core/connectivity/connectivity.service';
import { ReconciliationRunRead, ShiftAnomaliesRead } from './reconciliation-http.models';

describe('ReconciliationStore', () => {
  let store: ReconciliationStore;
  let mockApi: {
    runReconciliation: ReturnType<typeof vi.fn>;
    getLatestReconciliation: ReturnType<typeof vi.fn>;
    getShiftAnomalies: ReturnType<typeof vi.fn>;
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

  it('preserves same Idempotency-Key on failed logical retry', async () => {
    const networkError = new Error('Network timeout');
    mockApi.runReconciliation.mockReturnValue(throwError(() => networkError));

    await expect(store.executeReconciliation(shiftId)).rejects.toThrow();

    const firstKey = store.getIdempotencyKeyForTest();
    expect(firstKey).toBeTruthy();

    // Retry with isRetry = true: must use SAME key
    mockApi.runReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomalies));

    await store.executeReconciliation(shiftId, true);

    expect(mockApi.runReconciliation).toHaveBeenLastCalledWith(shiftId, firstKey);
  });

  it('generates a new key on rerun (Analizar nuevamente)', async () => {
    mockApi.runReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomalies));

    // First run
    await store.executeReconciliation(shiftId);
    const firstCallKey = mockApi.runReconciliation.mock.calls[0][1];

    // Rerun (new command)
    await store.executeReconciliation(shiftId, false);
    const secondCallKey = mockApi.runReconciliation.mock.calls[1][1];

    expect(firstCallKey).not.toBe(secondCallKey);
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
});
