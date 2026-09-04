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
} from '@ant-design/icons-angular/icons';

import { PaymentsListPageComponent } from './payments-list-page.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../data-access/in-memory-payments.repository';

describe('PaymentsListPageComponent', () => {
  let component: PaymentsListPageComponent;
  let fixture: ComponentFixture<PaymentsListPageComponent>;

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
        ]),
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
      ],
    }).compileComponents();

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
});
