import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  DollarOutline,
  MobileOutline,
  BankOutline,
  CreditCardOutline,
  WalletOutline,
} from '@ant-design/icons-angular/icons';
import { PaymentMethodBadgeComponent } from './payment-method-badge.component';
import { PaymentMethod } from '../../../features/payments/domain/payment.model';

describe('PaymentMethodBadgeComponent', () => {
  let component: PaymentMethodBadgeComponent;
  let fixture: ComponentFixture<PaymentMethodBadgeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PaymentMethodBadgeComponent],
      providers: [
        provideNzIcons([
          DollarOutline,
          MobileOutline,
          BankOutline,
          CreditCardOutline,
          WalletOutline,
        ]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PaymentMethodBadgeComponent);
    component = fixture.componentInstance;
  });

  const methods: { method: PaymentMethod; label: string; icon: string }[] = [
    { method: 'CASH', label: 'Efectivo', icon: 'dollar' },
    { method: 'YAPE', label: 'Yape', icon: 'mobile' },
    { method: 'PLIN', label: 'Plin', icon: 'mobile' },
    { method: 'BANK_TRANSFER', label: 'Transferencia', icon: 'bank' },
    { method: 'CARD', label: 'Tarjeta', icon: 'credit-card' },
  ];

  for (const { method, label, icon } of methods) {
    it(`renders correctly for ${method} with label "${label}" and icon "${icon}"`, () => {
      fixture.componentRef.setInput('method', method);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const badge = el.querySelector('.method-badge');
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toContain(label);
      expect(component.iconName()).toBe(icon);
      // Ensure no prohibited pill class
      expect(badge?.classList.contains('pill')).toBe(false);
    });
  }
});
