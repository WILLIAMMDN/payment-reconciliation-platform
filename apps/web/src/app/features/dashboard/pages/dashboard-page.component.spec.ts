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
  ReloadOutline,
  SyncOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
  EyeOutline,
  InboxOutline,
} from '@ant-design/icons-angular/icons';

import { DashboardPageComponent } from './dashboard-page.component';
import { SalesRepository } from '../../sales/data-access/sales.repository';
import { InMemorySalesRepository } from '../../sales/data-access/in-memory-sales.repository';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { InMemoryCashRepository } from '../../cash/data-access/in-memory-cash.repository';
import { PaymentsRepository } from '../../payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../payments/data-access/in-memory-payments.repository';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';

describe('DashboardPageComponent', () => {
  let component: DashboardPageComponent;
  let fixture: ComponentFixture<DashboardPageComponent>;
  let sessionStore: InMemorySessionStore;
  let shiftContext: ShiftContextService;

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
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: CashRepository, useClass: InMemoryCashRepository },
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
      ],
    }).compileComponents();

    sessionStore = TestBed.inject(InMemorySessionStore);
    shiftContext = TestBed.inject(ShiftContextService);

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

  it('should display digital payments total formatted accurately without misleading placeholders', () => {
    const el = fixture.nativeElement as HTMLElement;
    // Sum authoritative Payment records: YAPE (35.00) + PLIN (20.00) = 55.00
    expect(component.digitalPaymentsTotal()).toBe('55.00');
    expect(component.digitalPaymentCount()).toBe(2);
    expect(el.textContent).toContain('55.00');
    expect(el.textContent).toContain('cobros registrados');
  });

  it('should display loading notice banner when isLoading is true', () => {
    component.isLoading.set(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const loadingBanner = el.querySelector('.dashboard-notices-container [role="status"]');
    expect(loadingBanner).not.toBeNull();
    expect(loadingBanner?.textContent).toContain('Cargando información operacional');
  });

  it('should display error notice banner when errorMessage is set and trigger reload on retry', async () => {
    let loadCalled = false;
    component.loadDashboardData = async () => {
      loadCalled = true;
    };
    component.errorMessage.set('Fallo de conexión al consultar transacciones');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const errorBanner = el.querySelector('.dashboard-notices-container [role="alert"]');
    expect(errorBanner).not.toBeNull();
    expect(errorBanner?.textContent).toContain('Fallo de conexión al consultar transacciones');

    const retryBtn = errorBanner?.querySelector('button.banner-action-btn') as HTMLButtonElement;
    expect(retryBtn).not.toBeNull();
    retryBtn.click();
    expect(loadCalled).toBe(true);
  });

  it('should display unopened shift notice when shift is not open and no active close', () => {
    shiftContext.currentShift.set(null);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Caja cerrada');
    expect(el.textContent).toContain('Abre el turno para habilitar cobros');
  });

  it('should render accessible empty state when there are no sales in the session', () => {
    sessionStore.sales.set([]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const emptyState = el.querySelector('app-empty-state');
    expect(emptyState).not.toBeNull();
    expect(emptyState?.textContent).toContain('La jornada todavía no tiene ventas');
    const actionLink = emptyState?.querySelector('a.empty-state-action-link');
    expect(actionLink?.getAttribute('href')).toBe('/sales/new');
  });

  it('should provide accessible navigation links to sale details', () => {
    const el = fixture.nativeElement as HTMLElement;
    const saleLink = el.querySelector('.desktop-only .sale-tag-link');
    expect(saleLink).not.toBeNull();
    expect(saleLink?.getAttribute('href')).toContain('/sales/');
    expect(saleLink?.getAttribute('aria-label')).toContain('Ver detalle de venta');

    const actionBtn = el.querySelector('.desktop-only .btn-table-action');
    expect(actionBtn).not.toBeNull();
    expect(actionBtn?.getAttribute('href')).toContain('/sales/');
  });
});
