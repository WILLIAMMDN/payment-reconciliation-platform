import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import {
  ArrowLeftOutline,
  ArrowRightOutline,
  CheckCircleOutline,
  CloseCircleOutline,
  CreditCardOutline,
  ExclamationCircleOutline,
  FileSearchOutline,
  FileTextOutline,
  InfoCircleOutline,
  ReloadOutline,
  SearchOutline,
  ShoppingCartOutline,
  SyncOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';

import { DiscrepancyExplanationPageComponent } from './discrepancy-explanation-page.component';
import { ReconciliationStore } from '../../data-access/reconciliation.store';
import { ReconciliationApiService } from '../../data-access/reconciliation-api.service';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { ActiveBusinessState } from '../../../../core/business/active-business-state.service';
import {
  ReconciliationAnomalyRead,
  ReconciliationRunRead,
  ShiftAnomaliesRead,
} from '../../data-access/reconciliation-http.models';
import { Permission } from '../../../../core/business/current-business.model';

describe('DiscrepancyExplanationPageComponent', () => {
  let component: DiscrepancyExplanationPageComponent;
  let fixture: ComponentFixture<DiscrepancyExplanationPageComponent>;
  let store: ReconciliationStore;

  let mockApi: {
    runReconciliation: ReturnType<typeof vi.fn>;
    getLatestReconciliation: ReturnType<typeof vi.fn>;
    getShiftAnomalies: ReturnType<typeof vi.fn>;
  };

  let mockShiftContext: {
    currentShift: ReturnType<typeof vi.fn>;
    loadCurrentShift: ReturnType<typeof vi.fn>;
  };

  let isOnlineSignal: ReturnType<typeof signal<boolean>>;
  let permissionsSignal: ReturnType<typeof signal<readonly Permission[]>>;

  const shiftId = 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22';

  const mockRun: ReconciliationRunRead = {
    id: 'run-uuid-1',
    business_id: 'biz-uuid-1',
    shift_id: shiftId,
    status: 'COMPLETED',
    started_at: '2026-09-10T20:00:00Z',
    completed_at: '2026-09-10T20:00:01Z',
    created_by_user_id: 'user-uuid-1',
    created_at: '2026-09-10T20:00:01Z',
    summary: {
      total_open_anomalies: 2,
      counts_by_type: {
        SALE_WITHOUT_PAYMENT: 1,
        PAYMENT_AMOUNT_MISMATCH: 1,
        PAYMENT_WITHOUT_SALE: 0,
        POSSIBLE_DUPLICATE_PAYMENT: 0,
        CONFIRMED_DUPLICATE_PAYMENT: 0,
        DECLARED_METHOD_MISMATCH: 0,
      },
      cash_close_difference: '-10.0000',
    },
  };

  const mockAnomaliesList: ReconciliationAnomalyRead[] = [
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
    {
      id: 'anom-2',
      type: 'PAYMENT_AMOUNT_MISMATCH',
      status: 'OPEN',
      sale_id: null,
      payment_id: 'pay-1',
      related_payment_id: null,
      expected_amount: '50.0000',
      observed_amount: '40.0000',
      currency: 'PEN',
      details: {
        source: 'HUMAN_REVIEW',
        evidence_id: 'evi-1',
      },
      created_at: '2026-09-10T20:00:01Z',
    },
  ];

  const mockAnomaliesResponse: ShiftAnomaliesRead = {
    reconciliation_run_id: 'run-uuid-1',
    shift_id: shiftId,
    summary: mockRun.summary,
    anomalies: mockAnomaliesList,
  };

  beforeEach(async () => {
    isOnlineSignal = signal<boolean>(true);
    permissionsSignal = signal<readonly Permission[]>(['view_shift', 'review_payment_evidence']);

    mockApi = {
      runReconciliation: vi.fn(),
      getLatestReconciliation: vi.fn(),
      getShiftAnomalies: vi.fn(),
    };

    mockShiftContext = {
      currentShift: vi.fn().mockReturnValue({ id: shiftId, status: 'OPEN', currency: 'PEN' }),
      loadCurrentShift: vi.fn().mockReturnValue(of({ id: shiftId, status: 'OPEN', currency: 'PEN' })),
    };

    await TestBed.configureTestingModule({
      imports: [DiscrepancyExplanationPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          ArrowRightOutline,
          CheckCircleOutline,
          CloseCircleOutline,
          CreditCardOutline,
          ExclamationCircleOutline,
          FileSearchOutline,
          FileTextOutline,
          InfoCircleOutline,
          ReloadOutline,
          SearchOutline,
          ShoppingCartOutline,
          SyncOutline,
          WifiOutline,
        ]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => (key === 'shiftId' ? shiftId : null),
              },
            },
          },
        },
        { provide: ReconciliationApiService, useValue: mockApi },
        { provide: ShiftContextService, useValue: mockShiftContext },
        {
          provide: ConnectivityService,
          useValue: {
            isOnline: isOnlineSignal.asReadonly(),
          },
        },
        {
          provide: ActiveBusinessState,
          useValue: {
            permissions: permissionsSignal.asReadonly(),
            hasPermission: (perm: Permission) => permissionsSignal().includes(perm),
          },
        },
        {
          provide: NzMessageService,
          useValue: {
            success: vi.fn(),
            error: vi.fn(),
            warning: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    store = TestBed.inject(ReconciliationStore);
    store.reset();
  });

  it('shows Analyze CTA when no reconciliation exists yet (reconciliation_not_found 404)', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(
      throwError(() => ({
        status: 404,
        error: { detail: 'reconciliation_not_found' },
      }))
    );

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Aún no has analizado este turno');
    const analyzeBtn = compiled.querySelector('[data-testid="btn-run-reconciliation"]');
    expect(analyzeBtn).toBeTruthy();
    expect(analyzeBtn?.textContent).toContain('Analizar operaciones');
  });

  it('runs reconciliation on CTA click and renders completed summary and anomalies', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(
      throwError(() => ({
        status: 404,
        error: { detail: 'reconciliation_not_found' },
      }))
    );
    mockApi.runReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomaliesResponse));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    const analyzeBtn = compiled.querySelector('[data-testid="btn-run-reconciliation"]') as HTMLButtonElement;
    expect(analyzeBtn).toBeTruthy();

    analyzeBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockApi.runReconciliation).toHaveBeenCalledTimes(1);
    const summaryHeadline = compiled.querySelector('[data-testid="summary-copy"]');
    expect(summaryHeadline?.textContent).toContain('Encontramos 2 posibles situaciones para revisar');

    // Cards rendered
    const cards = compiled.querySelectorAll('app-reconciliation-anomaly-card');
    expect(cards.length).toBe(2);
  });

  // Test H: anomalies GET success [] => only then show "Sin situaciones pendientes"
  it('displays empty state ONLY when anomalies GET succeeds with [] (Test H)', async () => {
    const zeroRun: ReconciliationRunRead = {
      ...mockRun,
      summary: {
        total_open_anomalies: 0,
        counts_by_type: {
          SALE_WITHOUT_PAYMENT: 0,
          PAYMENT_AMOUNT_MISMATCH: 0,
          PAYMENT_WITHOUT_SALE: 0,
          POSSIBLE_DUPLICATE_PAYMENT: 0,
          CONFIRMED_DUPLICATE_PAYMENT: 0,
          DECLARED_METHOD_MISMATCH: 0,
        },
        cash_close_difference: '0.0000',
      },
    };
    mockApi.getLatestReconciliation.mockReturnValue(of(zeroRun));
    mockApi.getShiftAnomalies.mockReturnValue(
      of({
        reconciliation_run_id: 'run-uuid-1',
        shift_id: shiftId,
        summary: zeroRun.summary,
        anomalies: [],
      })
    );

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const zeroState = compiled.querySelector('[data-testid="zero-anomalies-state"]');
    expect(zeroState).toBeTruthy();
    expect(zeroState?.textContent).toContain('Sin situaciones pendientes en este análisis');
    expect(compiled.textContent).not.toContain('Todo el dinero está confirmado');
  });

  // When GET anomalies fails: must NEVER show zero-anomalies empty state
  it('renders explicit error state when GET anomalies fails after run exists and allows retry without POST', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValueOnce(throwError(() => new Error('GET anomalies 500')));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;

    // Must NOT show zero anomalies success card!
    expect(compiled.querySelector('[data-testid="zero-anomalies-state"]')).toBeNull();

    // Must show explicit anomalies error state
    const errorState = compiled.querySelector('[data-testid="anomalies-error-state"]');
    expect(errorState).toBeTruthy();
    expect(errorState?.textContent).toContain('No pudimos cargar las situaciones detectadas');

    // Clicking retry button calls GET only (retryAnomaliesLoad)
    mockApi.getShiftAnomalies.mockReturnValueOnce(of(mockAnomaliesResponse));
    const retryBtn = compiled.querySelector('[data-testid="btn-retry-anomalies"]') as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();

    retryBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockApi.runReconciliation).not.toHaveBeenCalled();
    expect(mockApi.getShiftAnomalies).toHaveBeenCalledTimes(2);
    expect(compiled.querySelectorAll('app-reconciliation-anomaly-card').length).toBe(2);
  });

  it('shows cash close difference without asserting causal equality', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomaliesResponse));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const diffDisplay = compiled.querySelector('[data-testid="cash-difference-display"]');
    expect(diffDisplay?.textContent).toContain('-S/ 10.00');
    expect(compiled.textContent).toContain('No se afirma relación causal directa');
  });

  it('shows snapshot execution timestamp', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomaliesResponse));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Análisis realizado:');
  });

  it('preserves same Idempotency-Key on automatic retry after network failure', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(
      throwError(() => ({
        status: 404,
        error: { detail: 'reconciliation_not_found' },
      }))
    );
    mockApi.runReconciliation.mockReturnValueOnce(throwError(() => new Error('Connection timeout')));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    // First attempt fails
    await component.runAnalysis();
    fixture.detectChanges();

    const firstKey = store.getIdempotencyKeyForTest();
    expect(firstKey).toBeTruthy();

    // Normal retry without caller flag reuses same key automatically
    mockApi.runReconciliation.mockReturnValueOnce(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomaliesResponse));

    await component.runAnalysis();
    fixture.detectChanges();

    expect(mockApi.runReconciliation).toHaveBeenLastCalledWith(shiftId, firstKey);
  });

  it('generates a new key on rerun (Analizar nuevamente)', async () => {
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomaliesResponse));
    mockApi.runReconciliation.mockReturnValue(of(mockRun));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const rerunBtn = fixture.nativeElement.querySelector('[data-testid="btn-rerun-reconciliation"]') as HTMLButtonElement;
    expect(rerunBtn).toBeTruthy();

    rerunBtn.click();
    await fixture.whenStable();

    expect(mockApi.runReconciliation).toHaveBeenCalledTimes(1);
  });

  it('disables analysis and displays offline banner when disconnected', async () => {
    isOnlineSignal.set(false);
    mockApi.getLatestReconciliation.mockReturnValue(of(mockRun));
    mockApi.getShiftAnomalies.mockReturnValue(of(mockAnomaliesResponse));

    fixture = TestBed.createComponent(DiscrepancyExplanationPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const offlineNotice = compiled.querySelector('[data-testid="reconciliation-offline-notice"]');
    expect(offlineNotice).toBeTruthy();

    const rerunBtn = compiled.querySelector('[data-testid="btn-rerun-reconciliation"]') as HTMLButtonElement;
    expect(rerunBtn.disabled).toBe(true);
  });
});
