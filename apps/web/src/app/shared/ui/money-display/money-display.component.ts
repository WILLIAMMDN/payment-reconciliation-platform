import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatExactMoneyDisplay, formatMinorUnits } from '../../domain/money';

export type MoneyDisplaySize = 'sm' | 'md' | 'lg' | 'xl';
export type MoneyDisplayVariant = 'default' | 'success' | 'danger' | 'warning' | 'muted';

@Component({
  selector: 'app-money-display',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="money-display"
      [class]="'size-' + size() + ' variant-' + variant()"
      [attr.aria-label]="ariaLabel()"
    >
      {{ formatted() }}
    </span>
  `,
  styles: `
    .money-display {
      font-family: var(--recon-font-sans);
      font-variant-numeric: tabular-nums;
      display: inline-flex;
      align-items: baseline;
      letter-spacing: -0.01em;
    }

    .size-sm {
      font-size: 13px;
      font-weight: 600;
    }

    .size-md {
      font-size: 15px;
      font-weight: 600;
    }

    .size-lg {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .size-xl {
      font-size: 28px;
      font-weight: 800;
      letter-spacing: -0.03em;
    }

    .variant-default {
      color: var(--recon-color-ink);
    }

    .variant-success {
      color: var(--recon-color-success);
    }

    .variant-danger {
      color: var(--recon-color-danger);
    }

    .variant-warning {
      color: var(--recon-color-warning);
    }

    .variant-muted {
      color: var(--recon-color-slate);
    }
  `,
})
export class MoneyDisplayComponent {
  readonly amountString = input<string | null>(null);
  readonly amountMinor = input<number | null>(null);
  readonly currency = input<string>('PEN');
  readonly size = input<MoneyDisplaySize>('md');
  readonly variant = input<MoneyDisplayVariant>('default');
  readonly showSign = input<boolean>(false);

  readonly formatted = computed(() => {
    const str = this.amountString();
    if (str != null) {
      const formatted = formatExactMoneyDisplay(str, this.currency());
      if (this.showSign() && !str.startsWith('-') && str !== '0.00') {
        return `+${formatted}`;
      }
      return formatted;
    }
    const amount = this.amountMinor() ?? 0;
    const formatted = formatMinorUnits(amount, this.currency());
    if (this.showSign() && amount > 0) {
      return `+${formatted}`;
    }
    return formatted;
  });

  readonly ariaLabel = computed(() => this.formatted());
}
