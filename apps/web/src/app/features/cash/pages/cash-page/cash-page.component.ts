import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTagComponent } from 'ng-zorro-antd/tag';

import { CashRepository } from '../../data-access/cash.repository';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { CashDifferenceBadgeComponent } from '../../../../shared/ui/cash-difference-badge/cash-difference-badge.component';

@Component({
  selector: 'app-cash-page',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    NzIconDirective,
    NzTableModule,
    NzTagComponent,
    MoneyDisplayComponent,
    CashDifferenceBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-page.component.html',
  styleUrl: './cash-page.component.css',
})
export class CashPageComponent {
  private readonly cashRepo = inject(CashRepository);

  readonly position = this.cashRepo.getCashPosition();
  readonly movements = this.cashRepo.getCashMovements();
  readonly activeClose = this.cashRepo.getActiveClose();
}
