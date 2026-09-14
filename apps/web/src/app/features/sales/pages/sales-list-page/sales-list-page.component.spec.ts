import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  PlusOutline,
  DollarOutline,
  MobileOutline,
  BankOutline,
  CreditCardOutline,
  ClockCircleOutline,
  ArrowRightOutline,
  EyeOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';

import { SalesListPageComponent } from './sales-list-page.component';
import { SalesRepository } from '../../data-access/sales.repository';
import { InMemorySalesRepository } from '../../data-access/in-memory-sales.repository';

describe('SalesListPageComponent', () => {
  let component: SalesListPageComponent;
  let fixture: ComponentFixture<SalesListPageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SalesListPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          PlusOutline,
          DollarOutline,
          MobileOutline,
          BankOutline,
          CreditCardOutline,
          ClockCircleOutline,
          ArrowRightOutline,
          EyeOutline,
          SyncOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SalesListPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create sales list component', () => {
    expect(component).toBeTruthy();
  });

  it('should render table headers and sales rows', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Ventas del Turno');
    const rows = el.querySelectorAll('.desktop-only tbody tr');
    expect(rows.length).toBeGreaterThan(0);
  });

  it('should filter sales by payment method', () => {
    component.selectedFilter.set('YAPE');
    fixture.detectChanges();
    for (const sale of component.filteredSales()) {
      expect(sale.primaryPaymentMethod).toBe('YAPE');
    }
  });

  it('renders "—" for unknown cashier and never "Usuario <uuid>"', () => {
    const salesRepo = TestBed.inject(SalesRepository) as InMemorySalesRepository;
    salesRepo['store'].sales.set([
      {
        id: 'sale-no-cashier',
        saleNumber: 'VTA-999',
        totalAmount: '45.00',
        currency: 'PEN',
        status: 'RECORDED',
        createdAt: '2026-09-09T10:00:00Z',
        createdByUserId: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
        cashierName: null,
      },
    ]);
    component.selectedFilter.set('ALL');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Usuario 018f01b5');
    const cashierCell = el.querySelector('.desktop-only .col-cashier');
    expect(cashierCell?.textContent?.trim()).toBe('—');
  });

  it('does NOT expose unsupported Tarjeta filter button', () => {
    const el = fixture.nativeElement as HTMLElement;
    const filterButtons = Array.from(el.querySelectorAll('.filter-btn')).map(
      (btn) => btn.textContent?.trim()
    );
    expect(filterButtons).toEqual(['Todos', 'Efectivo', 'Yape', 'Plin', 'Transferencia']);
    expect(filterButtons).not.toContain('Tarjeta');
  });

  it('displays error banner and retry button when the sales refresh fails', async () => {
    const salesRepo = TestBed.inject(SalesRepository);
    vi.spyOn(salesRepo, 'ensureSalesLoaded').mockReturnValueOnce({
      freshness: 'stale',
      servedFromCache: true,
      revalidating: true,
      settled: Promise.reject(new Error('Network error on sales load')),
    });

    await component.loadSales();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const errorBanner = el.querySelector('.error-banner');
    expect(errorBanner).not.toBeNull();
    expect(errorBanner?.textContent).toContain('Network error on sales load');
    expect(errorBanner?.querySelector('.btn-retry-action')).not.toBeNull();
  });
});
