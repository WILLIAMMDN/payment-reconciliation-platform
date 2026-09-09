import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { HttpCashRepository } from './http-cash.repository';
import { CashCloseApiService } from './cash-close-api.service';
import { CashMovementsApiService } from './cash-movements-api.service';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import {
  CashCloseRead,
  CashPositionRead,
} from './cash-close-http.models';
import { CashMovementRead } from './cash-movements-http.models';
import { ShiftRead } from '../../../core/shifts/shifts-http.models';

describe('HttpCashRepository', () => {
  let repository: HttpCashRepository;
  let closeApiMock: {
    getCashPosition: ReturnType<typeof vi.fn>;
    closeShift: ReturnType<typeof vi.fn>;
    getCashClose: ReturnType<typeof vi.fn>;
  };
  let movementsApiMock: {
    createCashMovement: ReturnType<typeof vi.fn>;
    reverseCashMovement: ReturnType<typeof vi.fn>;
  };
  let shiftContext: ShiftContextService;

  const mockShift: ShiftRead = {
    id: 'shift-uuid-1',
    business_id: 'biz-uuid-1',
    register_id: 'reg-uuid-1',
    opened_by_user_id: 'user-uuid-1',
    opened_at: '2026-09-09T10:00:00Z',
    closed_by_user_id: null,
    closed_at: null,
    opening_cash: '100.00',
    currency: 'PEN',
    status: 'OPEN',
    created_at: '2026-09-09T10:00:00Z',
    updated_at: '2026-09-09T10:00:00Z',
  };

  const mockPosition: CashPositionRead = {
    shift_id: mockShift.id,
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
    calculated_at: '2026-09-09T11:00:00Z',
  };

  beforeEach(() => {
    closeApiMock = {
      getCashPosition: vi.fn().mockReturnValue(of(mockPosition)),
      closeShift: vi.fn(),
      getCashClose: vi.fn(),
    };

    movementsApiMock = {
      createCashMovement: vi.fn(),
      reverseCashMovement: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        HttpCashRepository,
        { provide: CashCloseApiService, useValue: closeApiMock },
        { provide: CashMovementsApiService, useValue: movementsApiMock },
        ShiftContextService,
      ],
    });

    repository = TestBed.inject(HttpCashRepository);
    shiftContext = TestBed.inject(ShiftContextService);

    shiftContext.setShift(mockShift);
  });

  it('should load cash position from backend and update signal', async () => {
    expect(repository.getCashPosition()()).toBeNull();

    await repository.refreshCashPosition();

    expect(closeApiMock.getCashPosition).toHaveBeenCalledWith(mockShift.id);
    expect(repository.getCashPosition()()).toEqual(mockPosition);
    expect(repository.getCashPosition()()?.expected_cash).toBe('130.00');
  });

  it('should reload cash position from backend after creating a cash movement', async () => {
    const movementResponse: CashMovementRead = {
      id: 'mov-uuid-1',
      business_id: mockShift.business_id,
      shift_id: mockShift.id,
      type: 'PAYOUT',
      amount: '20.00',
      currency: 'PEN',
      reason: 'Pago de delivery',
      reverses_cash_movement_id: null,
      created_by_user_id: 'user-uuid-1',
      occurred_at: '2026-09-09T11:00:00Z',
      created_at: '2026-09-09T11:00:00Z',
    };

    movementsApiMock.createCashMovement.mockReturnValue(of(movementResponse));

    await repository.createMovement('PAYOUT', '20.00', 'Pago de delivery', 'key-mov-1');

    expect(movementsApiMock.createCashMovement).toHaveBeenCalled();
    // Requirement 34: verify GET cash-position is called again after movement creation
    expect(closeApiMock.getCashPosition).toHaveBeenCalledWith(mockShift.id);
  });

  it('should reload cash position from backend after reversing a cash movement', async () => {
    const reversalResponse: CashMovementRead = {
      id: 'rev-uuid-1',
      business_id: mockShift.business_id,
      shift_id: mockShift.id,
      type: 'REVERSAL',
      amount: '20.00',
      currency: 'PEN',
      reason: 'Error de tipeo',
      reverses_cash_movement_id: 'mov-uuid-1',
      created_by_user_id: 'user-uuid-1',
      occurred_at: '2026-09-09T11:05:00Z',
      created_at: '2026-09-09T11:05:00Z',
    };

    movementsApiMock.reverseCashMovement.mockReturnValue(of(reversalResponse));

    await repository.reverseMovement('mov-uuid-1', 'Error de tipeo', 'key-rev-1');

    expect(movementsApiMock.reverseCashMovement).toHaveBeenCalled();
    // Verify GET cash-position is called again after reversal
    expect(closeApiMock.getCashPosition).toHaveBeenCalledWith(mockShift.id);
  });

  it('should close shift via backend, update activeClose, and transition ShiftContext to closed', async () => {
    const mockCloseResponse: CashCloseRead = {
      id: 'close-uuid-1',
      business_id: mockShift.business_id,
      shift_id: mockShift.id,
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
      closed_by_user_id: 'user-uuid-1',
      closed_at: '2026-09-09T12:00:00Z',
    };

    closeApiMock.closeShift.mockReturnValue(of(mockCloseResponse));

    const result = await repository.closeShift(
      mockShift.id,
      '130.00',
      'PEN',
      'idempotency-key-001'
    );

    expect(result).toEqual(mockCloseResponse);
    expect(closeApiMock.closeShift).toHaveBeenCalledWith(
      mockShift.id,
      { observed_cash: '130.00', currency: 'PEN' },
      'idempotency-key-001'
    );

    expect(repository.getActiveClose()()).toEqual(mockCloseResponse);
    // Shift context must no longer be open
    expect(shiftContext.isShiftOpen()).toBe(false);
    expect(shiftContext.currentShift()?.status).toBe('CLOSED');
  });
});
