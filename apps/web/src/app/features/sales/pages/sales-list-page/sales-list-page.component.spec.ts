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
});
