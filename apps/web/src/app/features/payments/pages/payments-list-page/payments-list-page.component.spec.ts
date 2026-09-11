import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
} from '@ant-design/icons-angular/icons';

import { PaymentsListPageComponent } from './payments-list-page.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../data-access/in-memory-payments.repository';
import { Payment } from '../../domain/payment.model';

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
        ]),
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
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

  it('should render accounting invariant notice banner', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Invariante Contable: Registro manual ≠ Fondo bancario confirmado');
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
});
