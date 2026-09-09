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
      gap: var(--recon-space-0-5);
      padding: 2px 8px;
      border-radius: var(--recon-radius-sm);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.4;
      border: 1px solid var(--recon-color-border);
      background-color: var(--recon-color-canvas);
      color: var(--recon-color-slate);
      white-space: nowrap;
    }

    .badge-icon {
      font-size: 12px;
    }

    .status-registered,
    .status-recorded {
      background-color: #f0f5ff;
      border-color: #adc6ff;
      color: #1d39c4;
    }

    .status-pending {
      background-color: #fffbe6;
      border-color: #ffe58f;
      color: #d48806;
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
