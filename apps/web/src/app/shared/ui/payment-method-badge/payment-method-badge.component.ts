import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import {
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
} from '../../../features/payments/domain/payment.model';

@Component({
  selector: 'app-payment-method-badge',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="method-badge" [class]="'method-' + method().toLowerCase()">
      <span nz-icon [nzType]="iconName()" class="badge-icon" aria-hidden="true"></span>
      <span class="badge-label">{{ label() }}</span>
    </span>
  `,
  styles: `
    .method-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--recon-space-0-5);
      padding: 2px 8px;
      border-radius: var(--recon-radius-sm);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.4;
      border: 1px solid var(--recon-color-border);
      background-color: var(--recon-color-surface);
      color: var(--recon-color-ink);
      white-space: nowrap;
    }

    .badge-icon {
      font-size: 13px;
    }

    .method-cash {
      background-color: #f6ffed;
      border-color: #b7eb8f;
      color: #389e0d;
    }

    .method-yape {
      background-color: #f9f0ff;
      border-color: #d3adf7;
      color: #722ed1;
    }

    .method-plin {
      background-color: #e6f7ff;
      border-color: #91d5ff;
      color: #096dd9;
    }

    .method-bank_transfer {
      background-color: #f0f5ff;
      border-color: #adc6ff;
      color: #1d39c4;
    }

    .method-card {
      background-color: #fff7e6;
      border-color: #ffd591;
      color: #d46b08;
    }
  `,
})
export class PaymentMethodBadgeComponent {
  readonly method = input.required<PaymentMethod>();

  readonly label = computed(() => PAYMENT_METHOD_LABELS[this.method()]);

  readonly iconName = computed(() => {
    switch (this.method()) {
      case 'CASH':
        return 'dollar';
      case 'YAPE':
      case 'PLIN':
        return 'mobile';
      case 'BANK_TRANSFER':
        return 'bank';
      case 'CARD':
        return 'credit-card';
    }
  });
}
