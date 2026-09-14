import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OperationalFeedService } from './operational-feed.service';
import { ActiveBusinessState } from '../business/active-business-state.service';
import { SalesApiService } from '../../features/sales/data-access/sales-api.service';
import { PaymentsApiService } from '../../features/payments/data-access/payments-api.service';
import { SaleRead } from '../../features/sales/data-access/sales-http.models';
import { PaymentRead } from '../../features/payments/data-access/payments-http.models';

const SALE: SaleRead = {
  id: 'sale-1',
  business_id: 'biz-1',
  branch_id: 'branch-1',
  register_id: 'register-1',
  shift_id: 'shift-1',
  sale_number: 'VTA-1',
  total_amount: '40.00',
  currency: 'PEN',
  status: 'RECORDED',
  created_by_user_id: 'user-1',
  occurred_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
} as SaleRead;

const PAYMENT: PaymentRead = {
  id: 'pay-1',
  business_id: 'biz-1',
  shift_id: 'shift-1',
  created_by_user_id: 'user-1',
  method: 'CASH',
  amount: '40.00',
  currency: 'PEN',
  verification_status: 'RECORDED',
  duplicate_status: 'NONE',
  occurred_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  allocation: {
    payment_id: 'pay-1',
    sale_id: 'sale-1',
    allocated_amount: '40.00',
    currency: 'PEN',
  },
} as PaymentRead;

describe('OperationalFeedService', () => {
  let feed: OperationalFeedService;
  let businessState: ActiveBusinessState;
  let listSales: ReturnType<typeof vi.fn>;
  let listPayments: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    listSales = vi.fn().mockReturnValue(of([SALE]));
    listPayments = vi.fn().mockReturnValue(of([PAYMENT]));

    TestBed.configureTestingModule({
      providers: [
        { provide: SalesApiService, useValue: { listSales } },
        { provide: PaymentsApiService, useValue: { listPayments } },
      ],
    });

    feed = TestBed.inject(OperationalFeedService);
    businessState = TestBed.inject(ActiveBusinessState);
    businessState.setActiveBusinessId('biz-1');
  });

  it('loads both operational lists exactly once for a cold read', async () => {
    const read = feed.read();

    expect(read.servedFromCache).toBe(false);
    await read.settled;

    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);
  });

  it('serves a subsequent read from the resident snapshot without new requests', async () => {
    await feed.read().settled;

    const second = feed.read();

    expect(second.servedFromCache).toBe(true);
    expect(second.revalidating).toBe(false);
    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);
  });

  it('collapses concurrent reads onto a single pair of in-flight requests', async () => {
    const sales$ = new Subject<readonly SaleRead[]>();
    const payments$ = new Subject<readonly PaymentRead[]>();
    listSales.mockReturnValue(sales$);
    listPayments.mockReturnValue(payments$);

    // What the Dashboard does: sales, payments and a manual refresh at once.
    const first = feed.read();
    const second = feed.read();
    const third = feed.load();

    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);

    sales$.next([SALE]);
    sales$.complete();
    payments$.next([PAYMENT]);
    payments$.complete();

    await Promise.all([first.settled, second.settled, third]);
    expect(listSales).toHaveBeenCalledTimes(1);
    expect(listPayments).toHaveBeenCalledTimes(1);
  });

  it('invalidates the resident snapshot when the active business changes', async () => {
    await feed.read().settled;
    expect(feed.hasResidentData()).toBe(true);

    businessState.setActiveBusinessId('biz-2');

    expect(feed.hasResidentData()).toBe(false);
    expect(feed.current().sales).toEqual([]);
    expect(feed.current().payments).toEqual([]);

    const afterSwitch = feed.read();
    expect(afterSwitch.servedFromCache).toBe(false);
    await afterSwitch.settled;
    expect(listSales).toHaveBeenCalledTimes(2);
  });

  it('never publishes a response that arrived after a business switch', async () => {
    const sales$ = new Subject<readonly SaleRead[]>();
    const payments$ = new Subject<readonly PaymentRead[]>();
    listSales.mockReturnValue(sales$);
    listPayments.mockReturnValue(payments$);

    const read = feed.read();
    businessState.setActiveBusinessId('biz-2');

    sales$.next([SALE]);
    sales$.complete();
    payments$.next([PAYMENT]);
    payments$.complete();
    await read.settled;

    expect(feed.current().sales).toEqual([]);
  });

  it('keeps data renderable but schedules a refresh after markStale', async () => {
    await feed.read().settled;
    feed.markStale();

    const afterMutation = feed.read();

    expect(afterMutation.servedFromCache).toBe(true);
    expect(afterMutation.freshness).toBe('stale');
    expect(afterMutation.revalidating).toBe(true);

    await afterMutation.settled;
    expect(listSales).toHaveBeenCalledTimes(2);
  });
});
