import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ActiveBusinessState } from '../business/active-business-state.service';
import { InMemorySessionStore } from '../session/in-memory-session.store';
import { ShiftContextService } from '../shifts/shift-context.service';
import { ShiftRead } from '../shifts/shifts-http.models';
import { HttpSalesRepository } from '../../features/sales/data-access/http-sales.repository';
import { SalesApiService } from '../../features/sales/data-access/sales-api.service';
import { SaleRead } from '../../features/sales/data-access/sales-http.models';
import { HttpPaymentsRepository } from '../../features/payments/data-access/http-payments.repository';
import { PaymentsApiService } from '../../features/payments/data-access/payments-api.service';
import { PaymentRead } from '../../features/payments/data-access/payments-http.models';
import { CashRepository } from '../../features/cash/data-access/cash.repository';
import { HttpCashRepository } from '../../features/cash/data-access/http-cash.repository';
import { CashCloseApiService } from '../../features/cash/data-access/cash-close-api.service';
import { CashPositionRead } from '../../features/cash/data-access/cash-close-http.models';

function saleOf(id: string, businessId: string): SaleRead {
  return {
    id,
    business_id: businessId,
    branch_id: 'branch-1',
    register_id: 'register-1',
    shift_id: 'shift-1',
    sale_number: `VTA-${id}`,
    total_amount: '40.00',
    currency: 'PEN',
    status: 'RECORDED',
    created_by_user_id: 'user-1',
    occurred_at: '2026-09-09T11:00:00Z',
    created_at: '2026-09-09T11:00:00Z',
  } as SaleRead;
}

function paymentOf(id: string, saleId: string, businessId: string): PaymentRead {
  return {
    id,
    business_id: businessId,
    shift_id: 'shift-1',
    created_by_user_id: 'user-1',
    method: 'CASH',
    amount: '40.00',
    currency: 'PEN',
    verification_status: 'RECORDED',
    duplicate_status: 'NONE',
    occurred_at: '2026-09-09T11:00:00Z',
    created_at: '2026-09-09T11:00:00Z',
    allocation: {
      payment_id: id,
      sale_id: saleId,
      allocated_amount: '40.00',
      currency: 'PEN',
    },
  } as PaymentRead;
}

function shiftOf(id: string): ShiftRead {
  return {
    id,
    business_id: 'biz-1',
    register_id: 'register-1',
    opened_by_user_id: 'user-1',
    opened_at: '2026-09-09T10:00:00Z',
    closed_by_user_id: null,
    closed_at: null,
    opening_cash: '100.00',
    currency: 'PEN',
    status: 'OPEN',
    created_at: '2026-09-09T10:00:00Z',
    updated_at: '2026-09-09T10:00:00Z',
  };
}

function positionOf(shiftId: string): CashPositionRead {
  return {
    shift_id: shiftId,
    currency: 'PEN',
    opening_cash: '100.00',
    cash_payments: '40.00',
    cash_in: '0.00',
    payout: '0.00',
    cash_drop: '0.00',
    reversals: { cash_in: '0.00', payout: '0.00', cash_drop: '0.00' },
    expected_cash: '140.00',
    calculated_at: '2026-09-09T11:00:00Z',
  };
}

/**
 * Exercises the navigation path a real operator takes: Dashboard, Ventas,
 * Pagos and Caja, back and forth, against one shared resident cache.
 */
describe('resident data across navigation', () => {
  let listSales: ReturnType<typeof vi.fn>;
  let listPayments: ReturnType<typeof vi.fn>;
  let getCashPosition: ReturnType<typeof vi.fn>;

  let salesRepo: HttpSalesRepository;
  let paymentsRepo: HttpPaymentsRepository;
  let cashRepo: HttpCashRepository;
  let businessState: ActiveBusinessState;
  let shiftContext: ShiftContextService;
  let store: InMemorySessionStore;

  beforeEach(() => {
    TestBed.resetTestingModule();

    listSales = vi.fn().mockReturnValue(of([saleOf('sale-1', 'biz-1')]));
    listPayments = vi.fn().mockReturnValue(of([paymentOf('pay-1', 'sale-1', 'biz-1')]));
    getCashPosition = vi.fn().mockImplementation((shiftId: string) => of(positionOf(shiftId)));

    TestBed.configureTestingModule({
      providers: [
        { provide: SalesApiService, useValue: { listSales, getSale: vi.fn(), createSale: vi.fn() } },
        { provide: PaymentsApiService, useValue: { listPayments, recordPayment: vi.fn() } },
        {
          provide: CashCloseApiService,
          useValue: { getCashPosition, getCashClose: vi.fn(), closeShift: vi.fn() },
        },
        { provide: CashRepository, useExisting: HttpCashRepository },
      ],
    });

    salesRepo = TestBed.inject(HttpSalesRepository);
    paymentsRepo = TestBed.inject(HttpPaymentsRepository);
    cashRepo = TestBed.inject(HttpCashRepository);
    businessState = TestBed.inject(ActiveBusinessState);
    shiftContext = TestBed.inject(ShiftContextService);
    store = TestBed.inject(InMemorySessionStore);

    businessState.setActiveBusinessId('biz-1');
    shiftContext.setShift(shiftOf('shift-1'));
  });

  it('issues one GET /sales and one GET /payments for a cold Dashboard visit', async () => {
    // What the Dashboard asks for on arrival.
    const reads = [
      salesRepo.ensureSalesLoaded(),
      paymentsRepo.ensurePaymentsLoaded(),
      cashRepo.ensureCashPosition(),
    ];
    await Promise.all(reads.map((read) => read.settled));

    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);
    expect(getCashPosition).toHaveBeenCalledTimes(1);

    expect(store.sales().map((sale) => sale.id)).toEqual(['sale-1']);
    expect(store.payments().map((payment) => payment.id)).toEqual(['pay-1']);
    expect(store.payments()[0].saleNumber).toBe('VTA-sale-1');
  });

  it('returns to the Dashboard without any request while data is fresh', async () => {
    await Promise.all(
      [
        salesRepo.ensureSalesLoaded(),
        paymentsRepo.ensurePaymentsLoaded(),
        cashRepo.ensureCashPosition(),
      ].map((read) => read.settled)
    );

    // Ventas -> Pagos -> Caja -> Dashboard, all within the resident window.
    const revisit = [
      salesRepo.ensureSalesLoaded(),
      paymentsRepo.ensurePaymentsLoaded(),
      cashRepo.ensureCashPosition(),
      salesRepo.ensureSalesLoaded(),
    ];

    expect(revisit.every((read) => read.servedFromCache)).toBe(true);
    expect(revisit.some((read) => read.revalidating)).toBe(false);

    await Promise.all(revisit.map((read) => read.settled));
    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);
    expect(getCashPosition).toHaveBeenCalledTimes(1);
  });

  it('does not duplicate in-flight requests when pages load concurrently', async () => {
    const reads = [
      salesRepo.ensureSalesLoaded(),
      paymentsRepo.ensurePaymentsLoaded(),
      cashRepo.ensureCashPosition(),
    ];

    // Both list repositories are backed by the same pair of endpoints.
    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);

    await Promise.all(reads.map((read) => read.settled));
    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);
  });

  it('shows a new sale at once and revalidates it on the next visit', async () => {
    await salesRepo.ensureSalesLoaded().settled;
    expect(listSales).toHaveBeenCalledTimes(1);

    shiftContext.activeBranch.set({ id: 'branch-1' } as never);
    const createdSale = saleOf('sale-new', 'biz-1');
    (TestBed.inject(SalesApiService).createSale as ReturnType<typeof vi.fn>).mockReturnValue(
      of(createdSale)
    );

    await salesRepo.createSale({ totalAmount: '25.00', paymentMethod: 'CASH' } as never);

    // Optimistic entry is on screen immediately, with no extra list request.
    expect(store.sales()[0].id).toBe('sale-new');
    expect(listSales).toHaveBeenCalledTimes(1);

    // The next visit still renders instantly, but revalidates in background.
    listSales.mockReturnValue(of([saleOf('sale-new', 'biz-1'), saleOf('sale-1', 'biz-1')]));
    const nextVisit = salesRepo.ensureSalesLoaded();
    expect(nextVisit.servedFromCache).toBe(true);
    expect(nextVisit.freshness).toBe('stale');
    expect(nextVisit.revalidating).toBe(true);

    await nextVisit.settled;
    expect(listSales).toHaveBeenCalledTimes(2);
    expect(store.sales().map((sale) => sale.id)).toEqual(['sale-new', 'sale-1']);
  });

  it('never serves one business data that belongs to another', async () => {
    await Promise.all(
      [salesRepo.ensureSalesLoaded(), paymentsRepo.ensurePaymentsLoaded()].map(
        (read) => read.settled
      )
    );
    expect(store.sales().map((sale) => sale.id)).toEqual(['sale-1']);

    // Business switch, exactly as BusinessContextService performs it.
    store.clearTenantData();
    businessState.setActiveBusinessId('biz-2');
    listSales.mockReturnValue(of([saleOf('sale-2', 'biz-2')]));
    listPayments.mockReturnValue(of([paymentOf('pay-2', 'sale-2', 'biz-2')]));

    const afterSwitch = salesRepo.ensureSalesLoaded();

    // Cold read: the previous tenant's lists are not renderable here.
    expect(afterSwitch.servedFromCache).toBe(false);
    expect(store.sales()).toEqual([]);

    await afterSwitch.settled;
    expect(store.sales().map((sale) => sale.id)).toEqual(['sale-2']);
  });

  it('scopes the drawer position to the business and the shift', async () => {
    await cashRepo.ensureCashPosition().settled;
    expect(getCashPosition).toHaveBeenCalledTimes(1);
    expect(cashRepo.getCashPosition()()?.shift_id).toBe('shift-1');

    // Same shift, still fresh: nothing is requested again.
    expect(cashRepo.ensureCashPosition().revalidating).toBe(false);
    expect(getCashPosition).toHaveBeenCalledTimes(1);

    // A new shift is a new scope.
    shiftContext.setShift(shiftOf('shift-2'));
    const newShiftRead = cashRepo.ensureCashPosition();
    expect(newShiftRead.servedFromCache).toBe(false);
    await newShiftRead.settled;
    expect(getCashPosition).toHaveBeenCalledTimes(2);

    // A different business is a new scope too, even for the same shift id.
    businessState.setActiveBusinessId('biz-2');
    const otherBusinessRead = cashRepo.ensureCashPosition();
    expect(otherBusinessRead.servedFromCache).toBe(false);
    await otherBusinessRead.settled;
    expect(getCashPosition).toHaveBeenCalledTimes(3);
  });

  it('does not request a drawer position when no shift is open', () => {
    shiftContext.setShift(null);

    const read = cashRepo.ensureCashPosition();

    expect(read.servedFromCache).toBe(true);
    expect(read.revalidating).toBe(false);
    expect(getCashPosition).not.toHaveBeenCalled();
  });

  it('keeps the previous lists when a background revalidation fails', async () => {
    await salesRepo.ensureSalesLoaded().settled;
    const residentSales = store.sales();

    listSales.mockImplementation(() => {
      throw new Error('backend unavailable');
    });

    await expect(salesRepo.loadSales()).rejects.toThrow('backend unavailable');

    // INVARIANT: a failed refresh never empties what the operator is reading.
    expect(store.sales()).toEqual(residentSales);
  });
});
