import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { HttpPaymentsRepository } from './http-payments.repository';
import { PaymentsApiService } from './payments-api.service';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { CashPaymentRead } from './payments-http.models';

describe('HttpPaymentsRepository', () => {
  let repository: HttpPaymentsRepository;
  let paymentsApiMock: {
    recordCashPayment: ReturnType<typeof vi.fn>;
  };
  let cashRepoMock: {
    refreshCashPosition: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    paymentsApiMock = {
      recordCashPayment: vi.fn(),
    };

    cashRepoMock = {
      refreshCashPosition: vi.fn().mockResolvedValue(null),
    };

    TestBed.configureTestingModule({
      providers: [
        HttpPaymentsRepository,
        { provide: PaymentsApiService, useValue: paymentsApiMock },
        { provide: CashRepository, useValue: cashRepoMock },
      ],
    });

    repository = TestBed.inject(HttpPaymentsRepository);
  });

  it('should record cash payment and refresh backend cash position', async () => {
    const mockPaymentRead: CashPaymentRead = {
      id: 'pay-uuid-1',
      business_id: 'biz-uuid-1',
      shift_id: 'shift-uuid-1',
      created_by_user_id: 'user-uuid-1',
      method: 'CASH',
      amount: '50.00',
      currency: 'PEN',
      verification_status: 'RECORDED',
      occurred_at: '2026-09-09T10:00:00Z',
      created_at: '2026-09-09T10:00:00Z',
      allocation: {
        payment_id: 'pay-uuid-1',
        sale_id: 'sale-uuid-1',
        allocated_amount: '50.00',
        currency: 'PEN',
      },
    };

    paymentsApiMock.recordCashPayment.mockReturnValue(of(mockPaymentRead));

    const result = await repository.recordCashPayment(
      'sale-uuid-1',
      'VTA-1001',
      '50.00',
      'PEN',
      'key-pay-001'
    );

    expect(result.id).toBe('pay-uuid-1');
    expect(result.method).toBe('CASH');
    expect(result.amount).toBe('50.00');

    // Requirement 35: verify backend cash-position reload is triggered
    expect(cashRepoMock.refreshCashPosition).toHaveBeenCalled();
  });
});
