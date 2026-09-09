import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import {
  DifferenceStatus,
  formatExactMoneyDisplay,
  formatMinorUnits,
  parseExactMoneyToBigInt,
} from '../../domain/money';
import { CashCloseStatus } from '../../../features/cash/data-access/cash-close-http.models';

@Component({
  selector: 'app-cash-difference-badge',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="diff-badge" [class]="badgeClass()">
      <span nz-icon [nzType]="iconName()" class="badge-icon" aria-hidden="true"></span>
      <span class="badge-text">{{ label() }}</span>
      @if (differenceAmount() === null && differenceMinor() !== undefined && status() !== 'BALANCED') {
        <span class="diff-amount">({{ formattedDiff() }})</span>
      }
    </span>
  `,
  styles: `
    .diff-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--recon-space-0-5);
      padding: 4px 10px;
      border-radius: var(--recon-radius-sm);
      font-size: 13px;
      font-weight: 600;
      line-height: 1.4;
      border: 1px solid var(--recon-color-border);
      white-space: nowrap;
    }

    .badge-icon {
      font-size: 14px;
    }

    .diff-amount {
      font-variant-numeric: tabular-nums;
      font-weight: 700;
    }

    /* Balanced = Success token #16803A */
    .diff-balanced {
      background-color: #edf8f0;
      border-color: #a7dfb8;
      color: var(--recon-color-success);
    }

    /* Shortage / Deficit = Danger token #C93636 */
    .diff-deficit,
    .diff-difference-shortage {
      background-color: #fdf2f2;
      border-color: #f8b4b4;
      color: var(--recon-color-danger);
    }

    /* Overage / Surplus = Warning token #B76A00 */
    .diff-surplus,
    .diff-difference-overage {
      background-color: #fef8ed;
      border-color: #fbd38d;
      color: var(--recon-color-warning);
    }
  `,
})
export class CashDifferenceBadgeComponent {
  readonly status = input<CashCloseStatus | DifferenceStatus | string>('BALANCED');
  readonly differenceAmount = input<string | null>(null);
  readonly differenceMinor = input<number>();
  readonly currency = input<string>('PEN');

  private readonly diffCalculation = computed(() => {
    const amountStr = this.differenceAmount();
    if (amountStr !== null && amountStr !== undefined) {
      try {
        const diffBigInt = parseExactMoneyToBigInt(amountStr);
        if (diffBigInt === 0n) {
          return { type: 'BALANCED' as const, amountStr };
        }
        if (diffBigInt < 0n) {
          return { type: 'SHORTAGE' as const, amountStr };
        }
        return { type: 'OVERAGE' as const, amountStr };
      } catch {
        return { type: 'BALANCED' as const, amountStr };
      }
    }
    return null;
  });

  readonly badgeClass = computed(() => {
    const calc = this.diffCalculation();
    if (calc) {
      switch (calc.type) {
        case 'BALANCED':
          return 'diff-balanced';
        case 'SHORTAGE':
          return 'diff-deficit';
        case 'OVERAGE':
          return 'diff-surplus';
      }
    }

    const st = this.status();
    if (st === 'BALANCED') return 'diff-balanced';
    if (st === 'DEFICIT') return 'diff-deficit';
    if (st === 'SURPLUS') return 'diff-surplus';
    return 'diff-balanced';
  });

  readonly label = computed(() => {
    const calc = this.diffCalculation();
    if (calc) {
      const cur = this.currency();
      switch (calc.type) {
        case 'BALANCED':
          return 'Caja cuadrada';
        case 'SHORTAGE': {
          const abs = calc.amountStr.startsWith('-') ? calc.amountStr.slice(1) : calc.amountStr;
          return `Faltante ${formatExactMoneyDisplay(abs, cur)}`;
        }
        case 'OVERAGE':
          return `Sobrante ${formatExactMoneyDisplay(calc.amountStr, cur)}`;
      }
    }

    switch (this.status()) {
      case 'BALANCED':
        return 'Cuadra';
      case 'DEFICIT':
        return 'Faltante';
      case 'SURPLUS':
        return 'Sobrante';
      default:
        return 'Cuadra';
    }
  });

  readonly iconName = computed(() => {
    const calc = this.diffCalculation();
    if (calc) {
      switch (calc.type) {
        case 'BALANCED':
          return 'check-circle';
        case 'SHORTAGE':
          return 'close-circle';
        case 'OVERAGE':
          return 'exclamation-circle';
      }
    }

    switch (this.status()) {
      case 'BALANCED':
        return 'check-circle';
      case 'DEFICIT':
        return 'close-circle';
      case 'SURPLUS':
        return 'exclamation-circle';
      default:
        return 'check-circle';
    }
  });

  readonly formattedDiff = computed(() => {
    const diff = this.differenceMinor();
    if (diff === undefined) return '';
    const formatted = formatMinorUnits(diff, this.currency());
    return diff > 0 ? `+${formatted}` : formatted;
  });
}
