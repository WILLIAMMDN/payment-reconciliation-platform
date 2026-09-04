import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { DifferenceStatus, formatMinorUnits } from '../../domain/money';

@Component({
  selector: 'app-cash-difference-badge',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="diff-badge" [class]="'diff-' + status().toLowerCase()">
      <span nz-icon [nzType]="iconName()" class="badge-icon" aria-hidden="true"></span>
      <span class="badge-text">{{ label() }}</span>
      @if (differenceMinor() !== undefined && status() !== 'BALANCED') {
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

    /* Balanced = Success token #16803A (NOT Lime!) */
    .diff-balanced {
      background-color: #edf8f0;
      border-color: #a7dfb8;
      color: var(--recon-color-success);
    }

    /* Deficit = Danger token #C93636 */
    .diff-deficit {
      background-color: #fdf2f2;
      border-color: #f8b4b4;
      color: var(--recon-color-danger);
    }

    /* Surplus = Warning token #B76A00 */
    .diff-surplus {
      background-color: #fef8ed;
      border-color: #fbd38d;
      color: var(--recon-color-warning);
    }
  `,
})
export class CashDifferenceBadgeComponent {
  readonly status = input.required<DifferenceStatus>();
  readonly differenceMinor = input<number>();

  readonly label = computed(() => {
    switch (this.status()) {
      case 'BALANCED':
        return 'Cuadra';
      case 'DEFICIT':
        return 'Faltante';
      case 'SURPLUS':
        return 'Sobrante';
    }
  });

  readonly iconName = computed(() => {
    switch (this.status()) {
      case 'BALANCED':
        return 'check-circle';
      case 'DEFICIT':
        return 'close-circle';
      case 'SURPLUS':
        return 'exclamation-circle';
    }
  });

  readonly formattedDiff = computed(() => {
    const diff = this.differenceMinor();
    if (diff === undefined) return '';
    const formatted = formatMinorUnits(diff);
    return diff > 0 ? `+${formatted}` : formatted;
  });
}
