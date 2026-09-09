import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { NzTagComponent } from 'ng-zorro-antd/tag';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { CashCloseRead } from '../../domain/cash.model';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { CashDifferenceBadgeComponent } from '../../../../shared/ui/cash-difference-badge/cash-difference-badge.component';

@Component({
  selector: 'app-cash-close-summary',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    NzTagComponent,
    NzIconDirective,
    MoneyDisplayComponent,
    CashDifferenceBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-close-summary.component.html',
  styleUrl: './cash-close-summary.component.css',
})
export class CashCloseSummaryComponent {
  readonly close = input.required<CashCloseRead>();
}
