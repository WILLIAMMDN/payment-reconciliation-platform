import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzTableModule } from 'ng-zorro-antd/table';

import { SalesRepository } from '../../sales/data-access/sales.repository';
import { CashRepository } from '../../cash/data-access/cash.repository';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { MoneyDisplayComponent } from '../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { CashDifferenceBadgeComponent } from '../../../shared/ui/cash-difference-badge/cash-difference-badge.component';

import { formatBigIntToExactMoney, parseExactMoneyToBigInt } from '../../../shared/domain/money';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    NzIconDirective,
    NzTableModule,
    MoneyDisplayComponent,
    PaymentMethodBadgeComponent,
    PaymentStatusBadgeComponent,
    CashDifferenceBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css',
})
export class DashboardPageComponent {
  private readonly salesRepo = inject(SalesRepository);
  private readonly cashRepo = inject(CashRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);

  readonly allSales = this.salesRepo.getSales();
  readonly cashPosition = this.cashRepo.getCashPosition();
  readonly activeClose = this.cashRepo.getActiveClose();
  readonly isShiftOpen = this.shiftContext.isShiftOpen;
  readonly currentShift = this.shiftContext.currentShift;

  readonly todaySalesCount = computed(() => this.allSales().length);

  readonly todaySalesTotal = computed(() => {
    const total = this.allSales().reduce(
      (acc, s) => acc + (s.totalAmount ? parseExactMoneyToBigInt(s.totalAmount) : 0n),
      0n
    );
    return formatBigIntToExactMoney(total);
  });

  readonly totalDigitalMinor = this.store.totalDigitalMinor;
  readonly digitalTotals = this.store.digitalTotals;

  readonly cashCollectedString = computed(() => {
    const pos = this.cashPosition();
    return pos?.cash_payments ?? '0.00';
  });

  readonly recentSales = computed(() => this.allSales().slice(0, 5));
}
