import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { ClockCircleOutline, ExclamationCircleOutline } from '@ant-design/icons-angular/icons';
import { PaymentStatusBadgeComponent } from './payment-status-badge.component';
import { PaymentStatus } from '../../../features/payments/domain/payment.model';

describe('PaymentStatusBadgeComponent', () => {
  let component: PaymentStatusBadgeComponent;
  let fixture: ComponentFixture<PaymentStatusBadgeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PaymentStatusBadgeComponent],
      providers: [provideNzIcons([ClockCircleOutline, ExclamationCircleOutline])],
    }).compileComponents();

    fixture = TestBed.createComponent(PaymentStatusBadgeComponent);
    component = fixture.componentInstance;
  });

  const statuses: { status: PaymentStatus; label: string; icon: string }[] = [
    { status: 'REGISTERED', label: 'Registrado', icon: 'clock-circle' },
    { status: 'RECORDED', label: 'Registrado', icon: 'clock-circle' },
    { status: 'PENDING', label: 'Pendiente', icon: 'exclamation-circle' },
  ];

  for (const { status, label, icon } of statuses) {
    it(`renders correctly for ${status} with label "${label}" and icon "${icon}"`, () => {
      fixture.componentRef.setInput('status', status);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const badge = el.querySelector('.status-badge');
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toContain(label);
      expect(component.iconName()).toBe(icon);
      // Ensure no prohibited pill class
      expect(badge?.classList.contains('pill')).toBe(false);
    });
  }
});
