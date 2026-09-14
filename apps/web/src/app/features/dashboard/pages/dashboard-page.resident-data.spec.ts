import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowRightOutline,
  BankOutline,
  CheckCircleOutline,
  ClockCircleOutline,
  CloseCircleOutline,
  CreditCardOutline,
  DollarOutline,
  ExclamationCircleOutline,
  EyeOutline,
  InboxOutline,
  InfoCircleOutline,
  MobileOutline,
  PlusOutline,
  ReloadOutline,
  ShoppingCartOutline,
  SyncOutline,
  WalletOutline,
  WarningOutline,
} from '@ant-design/icons-angular/icons';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardPageComponent } from './dashboard-page.component';
import { SalesRepository } from '../../sales/data-access/sales.repository';
import { InMemorySalesRepository } from '../../sales/data-access/in-memory-sales.repository';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { InMemoryCashRepository } from '../../cash/data-access/in-memory-cash.repository';
import { PaymentsRepository } from '../../payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../payments/data-access/in-memory-payments.repository';
import { ResidentRead } from '../../../core/cache/resident-resource';
import { Sale } from '../../sales/domain/sale.model';

/** A read that hits the network because nothing is resident yet. */
function coldRead<T>(settled: Promise<T | null>): ResidentRead<T> {
  return { freshness: 'empty', servedFromCache: false, revalidating: true, settled };
}

/** A read served from resident data that still revalidates in background. */
function staleRead<T>(settled: Promise<T | null>): ResidentRead<T> {
  return { freshness: 'stale', servedFromCache: true, revalidating: true, settled };
}

/** A read fully satisfied by fresh resident data. */
function freshRead<T>(): ResidentRead<T> {
  return {
    freshness: 'fresh',
    servedFromCache: true,
    revalidating: false,
    settled: Promise.resolve(null),
  };
}

describe('DashboardPageComponent resident-data navigation', () => {
  let fixture: ComponentFixture<DashboardPageComponent>;
  let component: DashboardPageComponent;
  let salesRepo: SalesRepository;
  let paymentsRepo: PaymentsRepository;
  let cashRepo: CashRepository;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          CheckCircleOutline,
          InfoCircleOutline,
          ShoppingCartOutline,
          CreditCardOutline,
          DollarOutline,
          MobileOutline,
          PlusOutline,
          WalletOutline,
          ArrowRightOutline,
          BankOutline,
          ClockCircleOutline,
          ReloadOutline,
          SyncOutline,
          CloseCircleOutline,
          ExclamationCircleOutline,
          EyeOutline,
          InboxOutline,
          WarningOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: CashRepository, useClass: InMemoryCashRepository },
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
      ],
    }).compileComponents();

    salesRepo = TestBed.inject(SalesRepository);
    paymentsRepo = TestBed.inject(PaymentsRepository);
    cashRepo = TestBed.inject(CashRepository);

    fixture = TestBed.createComponent(DashboardPageComponent);
    component = fixture.componentInstance;
  });

  /**
   * Drains every pending microtask. The component resolves its reads with plain
   * promises, which `whenStable()` does not track in a zoneless application.
   */
  async function flushReads(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  function loadingBanner(): Element | null {
    return (fixture.nativeElement as HTMLElement).querySelector('.variant-loading');
  }

  it('never enters full-page loading when every read is served from resident data', async () => {
    vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValue(freshRead());
    vi.spyOn(paymentsRepo, 'ensurePaymentsLoaded').mockReturnValue(freshRead());
    vi.spyOn(cashRepo, 'ensureCashPosition').mockReturnValue(freshRead());

    fixture.detectChanges();
    await flushReads();
    fixture.detectChanges();

    expect(component.isLoading()).toBe(false);
    expect(component.isRevalidating()).toBe(false);
    expect(loadingBanner()).toBeNull();
  });

  it('renders resident data immediately while a stale refresh runs in background', async () => {
    let releaseSales: () => void = () => undefined;
    const salesSettled = new Promise<null>((resolve) => {
      releaseSales = () => resolve(null);
    });

    vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValue(
      staleRead<readonly Sale[]>(salesSettled)
    );
    vi.spyOn(paymentsRepo, 'ensurePaymentsLoaded').mockReturnValue(freshRead());
    vi.spyOn(cashRepo, 'ensureCashPosition').mockReturnValue(freshRead());

    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    // Background refresh in progress, but no full-page skeleton.
    expect(component.isRevalidating()).toBe(true);
    expect(component.isLoading()).toBe(false);
    expect(loadingBanner()).toBeNull();
    // The resident sales are on screen the whole time.
    expect(component.todaySalesCount()).toBeGreaterThan(0);

    releaseSales();
    await flushReads();
    fixture.detectChanges();

    expect(component.isRevalidating()).toBe(false);
    expect(component.staleNotice()).toBeNull();
  });

  it('shows full-page loading only when there is nothing resident to render', async () => {
    let releaseSales: () => void = () => undefined;
    const salesSettled = new Promise<null>((resolve) => {
      releaseSales = () => resolve(null);
    });

    vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValue(
      coldRead<readonly Sale[]>(salesSettled)
    );
    vi.spyOn(paymentsRepo, 'ensurePaymentsLoaded').mockReturnValue(freshRead());
    vi.spyOn(cashRepo, 'ensureCashPosition').mockReturnValue(freshRead());

    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.isLoading()).toBe(true);
    expect(loadingBanner()).not.toBeNull();

    releaseSales();
    await flushReads();
    fixture.detectChanges();

    expect(component.isLoading()).toBe(false);
    expect(loadingBanner()).toBeNull();
  });

  it('keeps resident data and warns when a silent refresh fails', async () => {
    vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValue(
      staleRead(Promise.reject(new Error('Fallo de red al refrescar')))
    );
    vi.spyOn(paymentsRepo, 'ensurePaymentsLoaded').mockReturnValue(freshRead());
    vi.spyOn(cashRepo, 'ensureCashPosition').mockReturnValue(freshRead());

    const residentSalesCount = component.todaySalesCount();

    fixture.detectChanges();
    await flushReads();
    fixture.detectChanges();

    // The failure is a notice, never an empty screen or a blocking error.
    expect(component.staleNotice()).toContain('Fallo de red al refrescar');
    expect(component.errorMessage()).toBeNull();
    expect(component.todaySalesCount()).toBe(residentSalesCount);
    expect((fixture.nativeElement as HTMLElement).querySelector('.variant-warning')).not.toBeNull();
  });

  it('reports a blocking error when the cold load fails and nothing is renderable', async () => {
    vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValue(
      coldRead(Promise.reject(new Error('Servicio no disponible')))
    );
    vi.spyOn(paymentsRepo, 'ensurePaymentsLoaded').mockReturnValue(freshRead());
    vi.spyOn(cashRepo, 'ensureCashPosition').mockReturnValue(freshRead());

    fixture.detectChanges();
    await flushReads();
    fixture.detectChanges();

    expect(component.errorMessage()).toContain('Servicio no disponible');
    expect(component.staleNotice()).toBeNull();
  });

  it('forces a revalidation when the operator presses Actualizar', async () => {
    const ensureSales = vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValue(freshRead());
    const ensurePayments = vi
      .spyOn(paymentsRepo, 'ensurePaymentsLoaded')
      .mockReturnValue(freshRead());
    const ensureCash = vi.spyOn(cashRepo, 'ensureCashPosition').mockReturnValue(freshRead());

    fixture.detectChanges();
    await flushReads();

    await component.loadDashboardData();

    expect(ensureSales).toHaveBeenLastCalledWith({ force: true });
    expect(ensurePayments).toHaveBeenLastCalledWith({ force: true });
    expect(ensureCash).toHaveBeenLastCalledWith({ force: true });
  });
});
