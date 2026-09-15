import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  InfoCircleOutline,
  DollarOutline,
  MobileOutline,
  BankOutline,
  CreditCardOutline,
  ClockCircleOutline,
  ExclamationCircleOutline,
  FileSearchOutline,
  UpOutline,
  CloseOutline,
  CheckOutline,
  SyncOutline,
  FileTextOutline,
  WifiOutline,
  ArrowRightOutline,
  EyeOutline,
  CameraOutline,
} from '@ant-design/icons-angular/icons';

import { PaymentsListPageComponent } from './payments-list-page.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../data-access/in-memory-payments.repository';
import { Payment } from '../../domain/payment.model';
import { CaptureOrchestratorService } from '../../data-access/capture-orchestrator.service';

describe('PaymentsListPageComponent', () => {
  let component: PaymentsListPageComponent;
  let fixture: ComponentFixture<PaymentsListPageComponent>;
  let paymentsRepo: InMemoryPaymentsRepository;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PaymentsListPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          InfoCircleOutline,
          DollarOutline,
          MobileOutline,
          BankOutline,
          CreditCardOutline,
          ClockCircleOutline,
          ExclamationCircleOutline,
          FileSearchOutline,
          UpOutline,
          CloseOutline,
          CheckOutline,
          SyncOutline,
          FileTextOutline,
          WifiOutline,
          ArrowRightOutline,
          EyeOutline,
          CameraOutline,
        ]),
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
        { provide: CaptureOrchestratorService, useValue: { pendingCount: signal(0) } },
      ],
    }).compileComponents();

    paymentsRepo = TestBed.inject(PaymentsRepository) as InMemoryPaymentsRepository;

    // Seed repository with sample cash and digital payments
    const cashPay: Payment = {
      id: 'pay-cash-1',
      saleId: 'sale-1',
      saleNumber: 'VTA-001',
      amount: '50.00',
      amountString: '50.00',
      currency: 'PEN',
      method: 'CASH',
      status: 'RECORDED',
      createdAt: '2026-09-09T10:00:00Z',
    };

    const digitalPay: Payment = {
      id: 'pay-digital-1',
      saleId: 'sale-2',
      saleNumber: 'VTA-002',
      amount: '35.00',
      amountString: '35.00',
      currency: 'PEN',
      method: 'YAPE',
      status: 'RECORDED',
      createdAt: '2026-09-09T10:05:00Z',
      reference: 'Pago digital registrado',
    };

    paymentsRepo['store'].payments.set([cashPay, digitalPay]);

    fixture = TestBed.createComponent(PaymentsListPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create payments list component', () => {
    expect(component).toBeTruthy();
  });

  it('should render accounting invariant notice banner with authoritative bank confirmation copy', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Un registro digital no confirma fondos bancarios');
    expect(el.textContent).toContain('requiere un extracto o una liquidación bancaria oficial');
    expect(el.textContent).toContain('respaldan el análisis operativo');
    expect(el.textContent).not.toContain('No se consideran confirmados hasta recibir la evidencia');
    expect(el.textContent).not.toContain('Tarjeta');
  });

  it('should filter payments between cash and digital', () => {
    component.filterType.set('CASH');
    fixture.detectChanges();
    for (const payment of component.filteredPayments()) {
      expect(payment.method).toBe('CASH');
    }

    component.filterType.set('DIGITAL');
    fixture.detectChanges();
    for (const payment of component.filteredPayments()) {
      expect(payment.method).not.toBe('CASH');
    }
  });

  it('should show OCR inspection button for digital payments and toggle inline card', () => {
    component.filterType.set('ALL');
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll('[data-testid="btn-toggle-ocr"]');
    // Exactly 1 digital payment seeded
    expect(buttons.length).toBe(1);

    // Initial state: no payment selected for OCR
    expect(component.selectedPaymentId()).toBeNull();
    expect(fixture.nativeElement.querySelector('app-ocr-result-card')).toBeNull();

    // Click OCR toggle button
    buttons[0].click();
    fixture.detectChanges();

    expect(component.selectedPaymentId()).toBe('pay-digital-1');
    expect(fixture.nativeElement.querySelector('app-ocr-result-card')).not.toBeNull();

    // Click again to close
    buttons[0].click();
    fixture.detectChanges();

    expect(component.selectedPaymentId()).toBeNull();
    expect(fixture.nativeElement.querySelector('app-ocr-result-card')).toBeNull();
  });

  it('renders "Ver venta" and NEVER fabricates a sale number from UUID slice when saleNumber is missing', () => {
    const paymentWithoutSaleNumber: Payment = {
      id: 'pay-no-num',
      saleId: '018f01b5-a2db-7cb6-9d62-a6bed3b2d425',
      saleNumber: undefined,
      amount: '75.00',
      amountString: '75.00',
      currency: 'PEN',
      method: 'CASH',
      status: 'RECORDED',
      createdAt: '2026-09-09T11:00:00Z',
    };

    paymentsRepo['store'].payments.set([paymentWithoutSaleNumber]);
    component.filterType.set('ALL');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Desktop link
    const desktopLink = el.querySelector('.desktop-only .sale-link');
    expect(desktopLink).toBeTruthy();
    expect(desktopLink?.textContent?.trim()).toBe('Ver venta');
    expect(desktopLink?.textContent).not.toContain('#018f01b5');

    // Mobile link
    const mobileLink = el.querySelector('.mobile-only .mobile-card-sublink');
    expect(mobileLink).toBeTruthy();
    expect(mobileLink?.textContent?.trim()).toBe('Ver venta');
    expect(mobileLink?.textContent).not.toContain('#018f01b5');
  });
});
