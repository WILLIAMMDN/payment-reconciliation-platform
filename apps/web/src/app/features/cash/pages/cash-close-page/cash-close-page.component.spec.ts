import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  WalletOutline,
  CheckCircleOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
  InfoCircleOutline,
  DashboardOutline,
  ReloadOutline,
  SyncOutline,
  FileSearchOutline,
  SearchOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { HttpErrorResponse } from '@angular/common/http';

import { CashClosePageComponent } from './cash-close-page.component';
import { CashRepository } from '../../data-access/cash.repository';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ShiftsApiService } from '../../../../core/shifts/shifts-api.service';
import { PendingCashCloseService } from '../../data-access/pending-cash-close.service';
import {
  CashCloseRead,
  CashPositionRead,
} from '../../domain/cash.model';
import { ShiftRead } from '../../../../core/shifts/shifts-http.models';

describe('CashClosePageComponent', () => {
  let component: CashClosePageComponent;
  let fixture: ComponentFixture<CashClosePageComponent>;
  let shiftContext: ShiftContextService;
  let pendingCloseService: PendingCashCloseService;

  const mockPosition: CashPositionRead = {
    shift_id: 'shift-uuid-001',
    currency: 'PEN',
    opening_cash: '100.00',
    cash_payments: '50.00',
    cash_in: '0.00',
    payout: '20.00',
    cash_drop: '0.00',
    reversals: {
      cash_in: '0.00',
      payout: '0.00',
      cash_drop: '0.00',
    },
    expected_cash: '130.00',
    calculated_at: '2026-09-09T12:00:00Z',
  };

  const mockOpenShift: ShiftRead = {
    id: 'shift-uuid-001',
    business_id: 'biz-uuid-001',
    register_id: 'reg-uuid-001',
    opened_by_user_id: 'user-uuid-001',
    opened_at: '2026-09-09T10:00:00Z',
    closed_by_user_id: null,
    closed_at: null,
    opening_cash: '100.00',
    currency: 'PEN',
    status: 'OPEN',
    created_at: '2026-09-09T10:00:00Z',
    updated_at: '2026-09-09T10:00:00Z',
  };

  let positionSignal = signal<CashPositionRead | null>(mockPosition);
  let activeCloseSignal = signal<CashCloseRead | null>(null);

  let cashRepoMock: {
    getCashPosition: ReturnType<typeof vi.fn>;
    getActiveClose: ReturnType<typeof vi.fn>;
    getCashMovements: ReturnType<typeof vi.fn>;
    loadCashPosition: ReturnType<typeof vi.fn>;
    loadCashClose: ReturnType<typeof vi.fn>;
    refreshCashPosition: ReturnType<typeof vi.fn>;
    closeShift: ReturnType<typeof vi.fn>;
    createMovement: ReturnType<typeof vi.fn>;
    reverseMovement: ReturnType<typeof vi.fn>;
  };

  let shiftsApiMock: {
    getCurrentShift: ReturnType<typeof vi.fn>;
    getShift: ReturnType<typeof vi.fn>;
    openShift: ReturnType<typeof vi.fn>;
  };

  let routeShiftId: string | null = null;

  beforeEach(async () => {
    sessionStorage.clear();
    routeShiftId = null;

    positionSignal = signal<CashPositionRead | null>(mockPosition);
    activeCloseSignal = signal<CashCloseRead | null>(null);

    cashRepoMock = {
      getCashPosition: vi.fn().mockImplementation(() => positionSignal),
      getActiveClose: vi.fn().mockImplementation(() => activeCloseSignal),
      getCashMovements: vi.fn().mockReturnValue(signal([])),
      loadCashPosition: vi.fn().mockReturnValue(of(mockPosition)),
      loadCashClose: vi.fn().mockReturnValue(of(null)),
      refreshCashPosition: vi.fn().mockResolvedValue(mockPosition),
      closeShift: vi.fn(),
      createMovement: vi.fn(),
      reverseMovement: vi.fn(),
    };

    shiftsApiMock = {
      getCurrentShift: vi.fn().mockReturnValue(of(mockOpenShift)),
      getShift: vi.fn().mockReturnValue(of(mockOpenShift)),
      openShift: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [CashClosePageComponent],
      providers: [
        provideRouter([
          { path: 'cash', component: CashClosePageComponent },
          { path: 'cash/close', component: CashClosePageComponent },
          { path: 'cash/close/:shiftId', component: CashClosePageComponent },
          { path: '**', component: CashClosePageComponent },
        ]),
        provideNzIcons([
          ArrowLeftOutline,
          WalletOutline,
          CheckCircleOutline,
          CloseCircleOutline,
          ExclamationCircleOutline,
          InfoCircleOutline,
          DashboardOutline,
          ReloadOutline,
          SyncOutline,
          FileSearchOutline,
          SearchOutline,
        ]),
        { provide: CashRepository, useValue: cashRepoMock },
        { provide: ShiftsApiService, useValue: shiftsApiMock },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => (key === 'shiftId' ? routeShiftId : null),
              },
            },
          },
        },
        {
          provide: NzMessageService,
          useValue: {
            success: vi.fn(),
            warning: vi.fn(),
            error: vi.fn(),
          },
        },
        ShiftContextService,
        PendingCashCloseService,
      ],
    }).compileComponents();

    shiftContext = TestBed.inject(ShiftContextService);
    pendingCloseService = TestBed.inject(PendingCashCloseService);
    shiftContext.setShift(mockOpenShift);

    fixture = TestBed.createComponent(CashClosePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create cash close component and show formula with backend expected cash', () => {
    expect(component).toBeTruthy();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Cierre de Turno y Arqueo de Caja');
    expect(el.textContent).toContain('130.00');
  });

  it('Requirement 29: should render BALANCED close with "Caja cuadrada"', async () => {
    const balancedResponse: CashCloseRead = {
      id: 'close-uuid-balanced',
      business_id: mockOpenShift.business_id,
      shift_id: mockOpenShift.id,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '130.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: 'user-uuid-001',
      closed_at: '2026-09-09T12:00:00Z',
    };

    cashRepoMock.closeShift.mockImplementation(async () => {
      activeCloseSignal.set(balancedResponse);
      shiftContext.markClosed(balancedResponse.closed_at, balancedResponse.closed_by_user_id);
      return balancedResponse;
    });

    component.countedInput.set('130.00');
    fixture.detectChanges();

    expect(component.liveDifference()?.status).toBe('BALANCED');
    expect(component.liveDifference()?.label).toBe('Caja cuadrada');

    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Caja cuadrada');
    expect(el.textContent).toContain('S/ 0.00');
  });

  it('Requirement 30: should render DIFFERENCE with negative amount as "Faltante"', async () => {
    const deficitResponse: CashCloseRead = {
      id: 'close-uuid-deficit',
      business_id: mockOpenShift.business_id,
      shift_id: mockOpenShift.id,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '125.00',
      difference_amount: '-5.00',
      status: 'DIFFERENCE',
      closed_by_user_id: 'user-uuid-001',
      closed_at: '2026-09-09T12:00:00Z',
    };

    cashRepoMock.closeShift.mockImplementation(async () => {
      activeCloseSignal.set(deficitResponse);
      shiftContext.markClosed(deficitResponse.closed_at, deficitResponse.closed_by_user_id);
      return deficitResponse;
    });

    component.countedInput.set('125.00');
    fixture.detectChanges();

    expect(component.liveDifference()?.status).toBe('DIFFERENCE');
    expect(component.liveDifference()?.label).toContain('Faltante S/ 5.00');

    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Faltante S/ 5.00');
  });

  it('Requirement 31: should render DIFFERENCE with positive amount as "Sobrante"', async () => {
    const surplusResponse: CashCloseRead = {
      id: 'close-uuid-surplus',
      business_id: mockOpenShift.business_id,
      shift_id: mockOpenShift.id,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '135.00',
      difference_amount: '5.00',
      status: 'DIFFERENCE',
      closed_by_user_id: 'user-uuid-001',
      closed_at: '2026-09-09T12:00:00Z',
    };

    cashRepoMock.closeShift.mockImplementation(async () => {
      activeCloseSignal.set(surplusResponse);
      shiftContext.markClosed(surplusResponse.closed_at, surplusResponse.closed_by_user_id);
      return surplusResponse;
    });

    component.countedInput.set('135.00');
    fixture.detectChanges();

    expect(component.liveDifference()?.status).toBe('DIFFERENCE');
    expect(component.liveDifference()?.label).toContain('Sobrante S/ 5.00');

    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Sobrante S/ 5.00');
  });

  it('Requirement 32: should reuse the SAME Idempotency-Key on retry with same observed_cash', async () => {
    let callCount = 0;
    let firstKey = '';
    let secondKey = '';

    cashRepoMock.closeShift.mockImplementation(async (_shiftId, _obs, _curr, key) => {
      callCount++;
      if (callCount === 1) {
        firstKey = key;
        throw new HttpErrorResponse({ status: 504, statusText: 'Gateway Timeout' });
      }
      secondKey = key;
      const success: CashCloseRead = {
        id: 'close-uuid-retry',
        business_id: mockOpenShift.business_id,
        shift_id: mockOpenShift.id,
        currency: 'PEN',
        opening_cash: '100.00',
        cash_payments: '50.00',
        net_cash_in: '0.00',
        net_payouts: '20.00',
        net_cash_drops: '0.00',
        cash_refunds: '0.00',
        expected_cash: '130.00',
        observed_cash: '130.00',
        difference_amount: '0.00',
        status: 'BALANCED',
        closed_by_user_id: 'user-uuid-001',
        closed_at: '2026-09-09T12:00:00Z',
      };
      activeCloseSignal.set(success);
      shiftContext.markClosed();
      return success;
    });

    component.countedInput.set('130.00');
    fixture.detectChanges();

    // First attempt fails with 504
    await component.confirmCashClose();
    fixture.detectChanges();

    expect(component.closeMutationState()).toBe('error');
    expect(firstKey).toBeTruthy();

    // Retry via confirmCashClose(true)
    await component.confirmCashClose(true);
    fixture.detectChanges();

    expect(component.closeMutationState()).toBe('success');
    expect(secondKey).toBe(firstKey);
    expect(cashRepoMock.closeShift).toHaveBeenCalledTimes(2);
  });

  it('Requirement 33: should transition shift to CLOSED and lock out subsequent close submissions on success', async () => {
    const successResponse: CashCloseRead = {
      id: 'close-uuid-lockout',
      business_id: mockOpenShift.business_id,
      shift_id: mockOpenShift.id,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '130.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: 'user-uuid-001',
      closed_at: '2026-09-09T12:00:00Z',
    };

    cashRepoMock.closeShift.mockImplementation(async () => {
      activeCloseSignal.set(successResponse);
      shiftContext.markClosed(successResponse.closed_at, successResponse.closed_by_user_id);
      return successResponse;
    });

    component.countedInput.set('130.00');
    fixture.detectChanges();

    await component.confirmCashClose();
    fixture.detectChanges();

    // Verification: Shift is closed
    expect(shiftContext.isShiftOpen()).toBe(false);
    expect(shiftContext.currentShift()?.status).toBe('CLOSED');

    // Verification: Lockout - form is replaced by summary, closing button no longer exists
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.btn-confirm-close')).toBeNull();
    expect(el.textContent).toContain('Turno de Caja Cerrado Oficialmente');
    expect(el.textContent).toContain('Solo Lectura / Auditado');

    // Second call should be prevented
    await component.confirmCashClose();
    expect(cashRepoMock.closeShift).toHaveBeenCalledTimes(1);
  });

  it('Requirement 12: should handle timeout + reload with backend committed', async () => {
    // 1. Shift OPEN
    expect(shiftContext.isShiftOpen()).toBe(true);

    // 2. Close command sent and client simulates timeout
    let sentKey = '';
    cashRepoMock.closeShift.mockImplementation(async (_shiftId, _obs, _curr, key) => {
      sentKey = key;
      throw new HttpErrorResponse({ status: 504, statusText: 'Gateway Timeout' });
    });

    component.countedInput.set('130.00');
    fixture.detectChanges();
    await component.confirmCashClose();
    fixture.detectChanges();

    // 3. Pending close state is preserved in sessionStorage
    const pending = pendingCloseService.getPending(mockOpenShift.id);
    expect(pending).not.toBeNull();
    expect(pending?.observedCash).toBe('130.00');
    expect(pending?.idempotencyKey).toBe(sentKey);
    expect(shiftContext.isShiftOpen()).toBe(true);

    // 4. Backend committed close in background: shift is CLOSED in backend
    const committedClose: CashCloseRead = {
      id: 'close-committed-after-timeout',
      business_id: mockOpenShift.business_id,
      shift_id: mockOpenShift.id,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '130.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: 'user-uuid-001',
      closed_at: '2026-09-09T12:05:00Z',
    };

    const closedShift: ShiftRead = {
      ...mockOpenShift,
      status: 'CLOSED',
      closed_at: '2026-09-09T12:05:00Z',
      closed_by_user_id: 'user-uuid-001',
    };

    shiftsApiMock.getShift.mockReturnValue(of(closedShift));
    cashRepoMock.loadCashClose.mockImplementation(() => {
      activeCloseSignal.set(committedClose);
      return of(committedClose);
    });

    // 5. Browser / component reload on /cash/close/{shiftId}
    routeShiftId = mockOpenShift.id;
    const reloadFixture = TestBed.createComponent(CashClosePageComponent);
    reloadFixture.detectChanges();
    await reloadFixture.componentInstance.initPromise;
    reloadFixture.detectChanges();

    // 6. Verified: displays official snapshot, zero extra close sent, pending command cleared
    const el = reloadFixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Turno de Caja Cerrado Oficialmente');
    expect(el.textContent).toContain('130.00');
    expect(cashRepoMock.closeShift).toHaveBeenCalledTimes(1); // Only the initial pre-reload call
    expect(pendingCloseService.getPending(mockOpenShift.id)).toBeNull();
  });

  it('Requirement 13: should handle timeout + reload with backend NOT committed, recovering observed_cash and same key', async () => {
    // 1. Pending close exists in sessionStorage for mockOpenShift
    const storedKey = 'idemp-key-saved-for-reload';
    pendingCloseService.savePending({
      shiftId: mockOpenShift.id,
      observedCash: '130.00',
      currency: 'PEN',
      idempotencyKey: storedKey,
    });

    // 2. Reload on /cash/close/{shiftId}, backend returns Shift OPEN
    routeShiftId = mockOpenShift.id;
    shiftsApiMock.getShift.mockReturnValue(of(mockOpenShift));

    const reloadFixture = TestBed.createComponent(CashClosePageComponent);
    reloadFixture.detectChanges();
    await reloadFixture.componentInstance.initPromise;
    reloadFixture.detectChanges();
    const reloadComponent = reloadFixture.componentInstance;

    // 3. Form recovers observed_cash and displays retry state
    expect(reloadComponent.countedInput()).toBe('130.00');
    expect(reloadComponent.closeMutationState()).toBe('error');
    expect(reloadComponent.isPendingRetry()).toBe(true);
    const el = reloadFixture.nativeElement as HTMLElement;
    expect(el.querySelector('.btn-retry-action')).not.toBeNull();

    // 4. User triggers retry
    let usedKey = '';
    const successClose: CashCloseRead = {
      id: 'close-success-after-reload',
      business_id: mockOpenShift.business_id,
      shift_id: mockOpenShift.id,
      currency: 'PEN',
      opening_cash: '100.00',
      cash_payments: '50.00',
      net_cash_in: '0.00',
      net_payouts: '20.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '130.00',
      observed_cash: '130.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: 'user-uuid-001',
      closed_at: '2026-09-09T12:10:00Z',
    };

    cashRepoMock.closeShift.mockImplementation(async (_shiftId, _obs, _curr, key) => {
      usedKey = key;
      activeCloseSignal.set(successClose);
      shiftContext.markClosed();
      return successClose;
    });

    await reloadComponent.confirmCashClose(true);
    reloadFixture.detectChanges();

    // 5. Verification: used SAME Idempotency-Key and cleaned pending session state
    expect(usedKey).toBe(storedKey);
    expect(reloadComponent.closeMutationState()).toBe('success');
    expect(pendingCloseService.getPending(mockOpenShift.id)).toBeNull();
  });

  it('Requirement 14: should load closed shift directly without calling getCurrentShift', async () => {
    // Initially empty shift context
    shiftContext.setShift(null);

    const closedShiftId = 'shift-direct-123';
    routeShiftId = closedShiftId;

    const closedShift: ShiftRead = {
      id: closedShiftId,
      business_id: 'biz-001',
      register_id: 'reg-001',
      opened_by_user_id: 'user-001',
      opened_at: '2026-09-09T08:00:00Z',
      closed_by_user_id: 'user-001',
      closed_at: '2026-09-09T16:00:00Z',
      opening_cash: '150.00',
      currency: 'PEN',
      status: 'CLOSED',
      created_at: '2026-09-09T08:00:00Z',
      updated_at: '2026-09-09T16:00:00Z',
    };

    const closedSnapshot: CashCloseRead = {
      id: 'close-snapshot-direct-123',
      business_id: 'biz-001',
      shift_id: closedShiftId,
      currency: 'PEN',
      opening_cash: '150.00',
      cash_payments: '80.00',
      net_cash_in: '0.00',
      net_payouts: '30.00',
      net_cash_drops: '0.00',
      cash_refunds: '0.00',
      expected_cash: '200.00',
      observed_cash: '200.00',
      difference_amount: '0.00',
      status: 'BALANCED',
      closed_by_user_id: 'user-001',
      closed_at: '2026-09-09T16:00:00Z',
    };

    shiftsApiMock.getShift.mockReturnValue(of(closedShift));
    cashRepoMock.loadCashClose.mockImplementation(() => {
      activeCloseSignal.set(closedSnapshot);
      return of(closedSnapshot);
    });

    const directFixture = TestBed.createComponent(CashClosePageComponent);
    directFixture.detectChanges();
    await directFixture.componentInstance.initPromise;
    directFixture.detectChanges();

    // Verify: GET /shifts/current was NOT called
    expect(shiftsApiMock.getCurrentShift).not.toHaveBeenCalled();
    expect(shiftsApiMock.getShift).toHaveBeenCalledWith(closedShiftId);
    expect(cashRepoMock.loadCashClose).toHaveBeenCalledWith(closedShiftId);

    // Verify: Snapshot rendered
    const el = directFixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Turno de Caja Cerrado Oficialmente');
    expect(el.textContent).toContain('200.00');
    expect(el.textContent).toContain('Caja cuadrada');
  });

  it('Requirement 15: should display coherent error when cash-close returns 404 cash_close_not_found', async () => {
    shiftContext.setShift(null);

    const closedShiftId = 'shift-missing-close-123';
    routeShiftId = closedShiftId;

    const closedShift: ShiftRead = {
      id: closedShiftId,
      business_id: 'biz-001',
      register_id: 'reg-001',
      opened_by_user_id: 'user-001',
      opened_at: '2026-09-09T08:00:00Z',
      closed_by_user_id: 'user-001',
      closed_at: '2026-09-09T16:00:00Z',
      opening_cash: '150.00',
      currency: 'PEN',
      status: 'CLOSED',
      created_at: '2026-09-09T08:00:00Z',
      updated_at: '2026-09-09T16:00:00Z',
    };

    shiftsApiMock.getShift.mockReturnValue(of(closedShift));
    cashRepoMock.loadCashClose.mockReturnValue(
      throwError(() => new HttpErrorResponse({
        status: 404,
        error: { application_code: 'cash_close_not_found' },
      }))
    );

    const notFoundFixture = TestBed.createComponent(CashClosePageComponent);
    notFoundFixture.detectChanges();
    await notFoundFixture.componentInstance.initPromise;
    notFoundFixture.detectChanges();
    const notFoundComponent = notFoundFixture.componentInstance;

    expect(notFoundComponent.snapshotLoadState()).toBe('error');
    expect(notFoundComponent.snapshotErrorMessage()).toBe('No se encontró el cierre de caja para este turno.');

    const el = notFoundFixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('No se pudo cargar el cierre de caja');
    expect(el.textContent).toContain('No se encontró el cierre de caja para este turno.');
    expect(el.querySelector('.summary-card')).toBeNull(); // No fabricated snapshot
  });
});
