import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of } from 'rxjs';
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
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { HttpErrorResponse } from '@angular/common/http';

import { CashClosePageComponent } from './cash-close-page.component';
import { CashRepository } from '../../data-access/cash.repository';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import {
  CashCloseRead,
  CashPositionRead,
} from '../../domain/cash.model';
import { ShiftRead } from '../../../../core/shifts/shifts-http.models';

describe('CashClosePageComponent', () => {
  let component: CashClosePageComponent;
  let fixture: ComponentFixture<CashClosePageComponent>;
  let shiftContext: ShiftContextService;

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

  beforeEach(async () => {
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

    await TestBed.configureTestingModule({
      imports: [CashClosePageComponent],
      providers: [
        provideRouter([]),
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
        ]),
        { provide: CashRepository, useValue: cashRepoMock },
        {
          provide: NzMessageService,
          useValue: {
            success: vi.fn(),
            warning: vi.fn(),
            error: vi.fn(),
          },
        },
        ShiftContextService,
      ],
    }).compileComponents();

    shiftContext = TestBed.inject(ShiftContextService);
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

    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Turno de Caja Cerrado Oficialmente');
    expect(el.textContent).toContain('Caja cuadrada');
    expect(balancedResponse.status).toBe('BALANCED');
  });

  it('Requirement 30: should render shortage with "Faltante S/ 5.00" and persisted status DIFFERENCE', async () => {
    const shortageResponse: CashCloseRead = {
      id: 'close-uuid-shortage',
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
      activeCloseSignal.set(shortageResponse);
      shiftContext.markClosed(shortageResponse.closed_at, shortageResponse.closed_by_user_id);
      return shortageResponse;
    });

    component.countedInput.set('125.00');
    fixture.detectChanges();

    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Faltante S/ 5.00');
    expect(shortageResponse.status).toBe('DIFFERENCE');
    expect(shortageResponse.difference_amount).toBe('-5.00');
  });

  it('Requirement 31: should render overage with "Sobrante S/ 5.00" and persisted status DIFFERENCE', async () => {
    const overageResponse: CashCloseRead = {
      id: 'close-uuid-overage',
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
      activeCloseSignal.set(overageResponse);
      shiftContext.markClosed(overageResponse.closed_at, overageResponse.closed_by_user_id);
      return overageResponse;
    });

    component.countedInput.set('135.00');
    fixture.detectChanges();

    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Sobrante S/ 5.00');
    expect(overageResponse.status).toBe('DIFFERENCE');
    expect(overageResponse.difference_amount).toBe('5.00');
  });

  it('Requirement 32: should maintain exact same Idempotency-Key and payload on retry after network failure', async () => {
    component.countedInput.set('130.00');
    fixture.detectChanges();

    // Call 1 fails (network error / timeout)
    cashRepoMock.closeShift.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 0, statusText: 'Timeout' })
    );

    await component.confirmCashClose(false);
    fixture.detectChanges();

    expect(component.closeMutationState()).toBe('error');
    expect(cashRepoMock.closeShift).toHaveBeenCalledTimes(1);

    const firstCallArgs = cashRepoMock.closeShift.mock.calls[0];
    const firstShiftId = firstCallArgs[0];
    const firstObserved = firstCallArgs[1];
    const firstCurrency = firstCallArgs[2];
    const firstKey = firstCallArgs[3];

    expect(firstShiftId).toBe(mockOpenShift.id);
    expect(firstObserved).toBe('130.00');
    expect(firstCurrency).toBe('PEN');
    expect(typeof firstKey).toBe('string');
    expect(firstKey.length).toBeGreaterThan(0);

    // Call 2: User clicks "Reintentar cierre"
    const replayResponse: CashCloseRead = {
      id: 'close-uuid-replay',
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
      activeCloseSignal.set(replayResponse);
      shiftContext.markClosed(replayResponse.closed_at, replayResponse.closed_by_user_id);
      return replayResponse;
    });

    await component.confirmCashClose(true);
    fixture.detectChanges();

    expect(component.closeMutationState()).toBe('success');
    expect(cashRepoMock.closeShift).toHaveBeenCalledTimes(2);

    const retryCallArgs = cashRepoMock.closeShift.mock.calls[1];
    const retryShiftId = retryCallArgs[0];
    const retryObserved = retryCallArgs[1];
    const retryCurrency = retryCallArgs[2];
    const retryKey = retryCallArgs[3];

    // Requirement 32: Idempotency-Key first == Idempotency-Key retry
    expect(retryKey).toBe(firstKey);
    // observed_cash first == observed_cash retry
    expect(retryObserved).toBe(firstObserved);
    expect(retryShiftId).toBe(firstShiftId);
    expect(retryCurrency).toBe(firstCurrency);
  });

  it('Requirement 33: should lockout submit button and mark ShiftContext closed after close success', async () => {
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
});
