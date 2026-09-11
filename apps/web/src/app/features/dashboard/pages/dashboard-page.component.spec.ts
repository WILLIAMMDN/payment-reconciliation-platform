import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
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
} from '@ant-design/icons-angular/icons';

import { DashboardPageComponent } from './dashboard-page.component';
import { SalesRepository } from '../../sales/data-access/sales.repository';
import { InMemorySalesRepository } from '../../sales/data-access/in-memory-sales.repository';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { InMemoryCashRepository } from '../../cash/data-access/in-memory-cash.repository';

describe('DashboardPageComponent', () => {
  let component: DashboardPageComponent;
  let fixture: ComponentFixture<DashboardPageComponent>;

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
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: CashRepository, useClass: InMemoryCashRepository },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the dashboard page component', () => {
    expect(component).toBeTruthy();
  });

  it('should display the 5 operational KPI metrics', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Ventas de hoy');
    expect(el.textContent).toContain('Cobrado en efectivo');
    expect(el.textContent).toContain('Efectivo en caja');
    expect(el.textContent).toContain('Pagos digitales');
    expect(el.textContent).toContain('Diferencia de caja');
  });

  it('should preserve exact decimal string for cash collected without Number conversion', () => {
    // Exact Money Invariant: Money is transported as decimal string and not converted to JS number
    const cashCollected = component.cashCollectedString();
    expect(typeof cashCollected).toBe('string');
    expect(cashCollected).toBe('40.00');

    // Verify it is not mixed with totalDigitalMinor
    expect(component.totalDigitalMinor()).toBeTypeOf('number');
    expect(cashCollected).not.toEqual(component.totalDigitalMinor());
  });

  it('should keep the cash shortcut without repeating the shell sale CTA', () => {
    const el = fixture.nativeElement as HTMLElement;
    const cashShortcut = el.querySelector('a.btn-secondary-action');
    expect(cashShortcut).not.toBeNull();
    expect(cashShortcut?.textContent).toContain('Arqueo de Caja');
    expect(cashShortcut?.getAttribute('href')).toBe('/cash');
    expect(el.querySelector('a.cta-btn-action')).toBeNull();
  });

  it('should display recent activity section with transaction rows', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Actividad Reciente');
    const tableRows = el.querySelectorAll('.desktop-only tbody tr');
    expect(tableRows.length).toBeGreaterThan(0);
  });
});
