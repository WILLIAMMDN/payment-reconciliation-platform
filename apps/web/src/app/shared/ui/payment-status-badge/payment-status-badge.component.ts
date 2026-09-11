import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import {
  PAYMENT_STATUS_LABELS,
  PaymentStatus,
} from '../../../features/payments/domain/payment.model';

@Component({
  selector: 'app-payment-status-badge',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="status-badge" [class]="'status-' + status().toLowerCase()">
      <span nz-icon [nzType]="iconName()" class="badge-icon" aria-hidden="true"></span>
      <span class="badge-label">{{ label() }}</span>
    </span>
  `,
  styles: `
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--recon-space-0-5, 4px);
      font-size: 12px;
      font-weight: 650;
      line-height: 1.4;
      color: var(--recon-color-slate, #526078);
      white-space: nowrap;
    }

    .badge-icon {
      font-size: 12px;
      color: var(--recon-color-slate, #526078);
    }

    .status-registered .badge-icon,
    .status-recorded .badge-icon {
      color: var(--recon-color-info, #1769d2);
    }

    .status-pending .badge-icon {
      color: var(--recon-color-warning, #b76a00);
    }
  `,
})
export class PaymentStatusBadgeComponent {
  readonly status = input.required<PaymentStatus>();

  readonly label = computed(() => PAYMENT_STATUS_LABELS[this.status()]);

  readonly iconName = computed(() => {
    return this.status() === 'PENDING' ? 'exclamation-circle' : 'clock-circle';
  });
}
