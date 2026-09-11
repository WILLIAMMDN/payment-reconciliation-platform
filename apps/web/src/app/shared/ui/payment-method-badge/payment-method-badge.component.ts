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
    @if (method()) {
      <span class="method-badge" [class]="'method-' + (method() || '').toLowerCase()">
        <span nz-icon [nzType]="iconName()" class="badge-icon" aria-hidden="true"></span>
        <span class="badge-label">{{ label() }}</span>
      </span>
    } @else {
      <span class="text-muted-dash">—</span>
    }
  `,
  styles: `
    .method-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--recon-space-0-5, 4px);
      padding: 2px 6px;
      border-radius: var(--recon-radius-sm, 4px);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.4;
      border: 1px solid var(--recon-color-border, #d6dde8);
      background-color: var(--recon-color-surface, #ffffff);
      color: var(--recon-color-ink, #111827);
      white-space: nowrap;
    }

    .text-muted-dash {
      color: var(--recon-color-slate, #64748b);
      font-weight: 500;
    }

    .badge-icon {
      font-size: 13px;
      color: var(--recon-color-slate, #526078);
    }

    .method-cash .badge-icon {
      color: var(--recon-color-success, #16803a);
    }

    .method-yape .badge-icon,
    .method-plin .badge-icon {
      color: var(--recon-color-primary, #255dff);
    }

    .method-bank_transfer .badge-icon,
    .method-card .badge-icon {
      color: var(--recon-color-slate, #526078);
    }
  `,
})
export class PaymentMethodBadgeComponent {
  readonly method = input<PaymentMethod | null | undefined>();

  readonly label = computed(() => {
    const m = this.method();
    return m ? PAYMENT_METHOD_LABELS[m] : '—';
  });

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
      default:
        return 'question';
    }
  });
}
