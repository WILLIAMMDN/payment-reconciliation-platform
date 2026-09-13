import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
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
import { NoticeBannerComponent } from '../../../shared/ui/notice-banner/notice-banner.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state/empty-state.component';

import {
  formatBigIntToExactMoney,
  parseExactMoneyToBigInt,
} from '../../../shared/domain/money';
import { getApiErrorMessage } from '../../../core/errors/api-error-mapper';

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
    NoticeBannerComponent,
    EmptyStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css',
})
export class DashboardPageComponent implements OnInit {
  private readonly salesRepo = inject(SalesRepository);
  private readonly cashRepo = inject(CashRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);

  readonly allSales = this.salesRepo.getSales();
  readonly cashPosition = this.cashRepo.getCashPosition();
  readonly activeClose = this.cashRepo.getActiveClose();
  readonly isShiftOpen = this.shiftContext.isShiftOpen;
  readonly currentShift = this.shiftContext.currentShift;
  readonly noRegisterAssigned = this.shiftContext.noRegisterAssigned;

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly todaySalesCount = computed(() => this.allSales().length);

  readonly todaySalesTotal = computed(() => {
    const total = this.allSales().reduce(
      (acc, s) => acc + (s.totalAmount ? parseExactMoneyToBigInt(s.totalAmount) : 0n),
      0n
    );
    return formatBigIntToExactMoney(total);
  });

  // Preserve canonical store references for contract consistency
  readonly totalDigitalMinor = this.store.totalDigitalMinor;
  readonly digitalTotals = this.store.digitalTotals;

  readonly cashCollectedString = computed(() => {
    const pos = this.cashPosition();
    return pos?.cash_payments ?? '0.00';
  });

  readonly digitalSalesCount = computed(() =>
    this.allSales().filter(
      (s) => s.primaryPaymentMethod && s.primaryPaymentMethod !== 'CASH'
    ).length
  );

  readonly digitalSalesTotal = computed(() => {
    const total = this.allSales()
      .filter((s) => s.primaryPaymentMethod && s.primaryPaymentMethod !== 'CASH')
      .reduce(
        (acc, s) => acc + (s.totalAmount ? parseExactMoneyToBigInt(s.totalAmount) : 0n),
        0n
      );
    return formatBigIntToExactMoney(total);
  });

  readonly recentSales = computed(() => this.allSales().slice(0, 5));

  ngOnInit(): void {
    void this.loadDashboardData();
  }

  async loadDashboardData(): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      await Promise.all([
        this.salesRepo.loadSales().catch((err: unknown) => {
          throw err;
        }),
        this.cashRepo.refreshCashPosition().catch(() => null),
      ]);
    } catch (err: unknown) {
      this.errorMessage.set(
        getApiErrorMessage(err, 'Error al consultar las transacciones de la jornada')
      );
    } finally {
      this.isLoading.set(false);
    }
  }
}
