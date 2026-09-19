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
import { PaymentsRepository } from '../../payments/data-access/payments.repository';
import { isDigitalMethod } from '../../payments/domain/payment.model';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { MoneyDisplayComponent } from '../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { CashDifferenceBadgeComponent } from '../../../shared/ui/cash-difference-badge/cash-difference-badge.component';
import { NoticeBannerComponent } from '../../../shared/ui/notice-banner/notice-banner.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state/empty-state.component';
import { StatusTagComponent } from '../../../shared/ui/status-tag/status-tag.component';

import {
  formatBigIntToExactMoney,
  parseExactMoneyToBigInt,
} from '../../../shared/domain/money';
import { getApiErrorMessage } from '../../../core/errors/api-error-mapper';
import { ResidentReadOptions } from '../../../core/cache/resident-resource';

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
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css',
})
export class DashboardPageComponent implements OnInit {
  private readonly salesRepo = inject(SalesRepository);
  private readonly cashRepo = inject(CashRepository);
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly shiftContext = inject(ShiftContextService);

  readonly allSales = this.salesRepo.getSales();
  readonly allPayments = this.paymentsRepo.getPayments();
  readonly cashPosition = this.cashRepo.getCashPosition();
  readonly activeClose = this.cashRepo.getActiveClose();
  readonly isShiftOpen = this.shiftContext.isShiftOpen;
  readonly currentShift = this.shiftContext.currentShift;
  readonly noRegisterAssigned = this.shiftContext.noRegisterAssigned;

  /** Full-page loading. Only ever true when there is nothing renderable yet. */
  readonly isLoading = signal<boolean>(false);
  /** Silent background revalidation over already renderable data. */
  readonly isRevalidating = signal<boolean>(false);
  /** Blocking error: the cold load failed and there is nothing to show. */
  readonly errorMessage = signal<string | null>(null);
  /** Non-blocking notice: resident data is shown but could not be refreshed. */
  readonly staleNotice = signal<string | null>(null);

  readonly isBusy = computed(() => this.isLoading() || this.isRevalidating());

  readonly todaySalesCount = computed(() => this.allSales().length);

  readonly todaySalesTotal = computed(() => {
    const total = this.allSales().reduce(
      (acc, s) => acc + (s.totalAmount ? parseExactMoneyToBigInt(s.totalAmount) : 0n),
      0n
    );
    return formatBigIntToExactMoney(total);
  });

  readonly cashCollectedString = computed(() => {
    const pos = this.cashPosition();
    return pos?.cash_payments ?? '0.00';
  });

  readonly digitalPaymentCount = computed(
    () => this.allPayments().filter((payment) => isDigitalMethod(payment.method)).length
  );

  readonly digitalPaymentsTotal = computed(() => {
    const total = this.allPayments()
      .filter((payment) => isDigitalMethod(payment.method))
      .reduce((acc, payment) => acc + parseExactMoneyToBigInt(payment.amount), 0n);
    return formatBigIntToExactMoney(total);
  });

  readonly recentSales = computed(() => this.allSales().slice(0, 5));

  ngOnInit(): void {
    void this.syncDashboardData();
  }

  /** Explicit user refresh: always revalidate against the server. */
  async loadDashboardData(): Promise<void> {
    await this.syncDashboardData({ force: true });
  }

  /**
   * Stale-while-revalidate entry point for the panel.
   *
   * Returning to the Dashboard reuses the resident sales, payments and cash
   * position of the active business, so the page paints immediately and only
   * revalidates in the background. The full-page loading state is reserved for
   * the case where there is genuinely nothing to render.
   */
  private async syncDashboardData(options: ResidentReadOptions = {}): Promise<void> {
    const reads = [
      this.salesRepo.ensureSalesLoaded(options),
      this.paymentsRepo.ensurePaymentsLoaded(options),
      this.cashRepo.ensureCashPosition(options),
    ];

    const hasRenderableData = reads.every((read) => read.servedFromCache);
    const revalidating = reads.some((read) => read.revalidating);

    if (!revalidating) {
      // Everything resident and fresh: nothing to do, nothing to flash.
      this.errorMessage.set(null);
      this.staleNotice.set(null);
      return;
    }

    if (hasRenderableData) {
      this.isRevalidating.set(true);
    } else {
      this.isLoading.set(true);
      this.errorMessage.set(null);
      this.staleNotice.set(null);
    }

    const failure = await settleAll(reads.map((read) => read.settled));

    this.isLoading.set(false);
    this.isRevalidating.set(false);

    if (failure === null) {
      this.errorMessage.set(null);
      this.staleNotice.set(null);
      return;
    }

    if (hasRenderableData) {
      // INVARIANT: a failed silent refresh never discards data the operator is
      // already reading. It is surfaced as a notice, not as an empty screen.
      this.staleNotice.set(
        getApiErrorMessage(
          failure,
          'No pudimos actualizar el panel. Estás viendo la última información disponible'
        )
      );
      return;
    }

    this.errorMessage.set(
      getApiErrorMessage(failure, 'No pudimos actualizar todos los datos operativos del panel')
    );
  }
}

/**
 * Await every read without letting the first rejection hide the others, and
 * report the first failure (if any).
 */
async function settleAll(pending: readonly Promise<unknown>[]): Promise<unknown | null> {
  const results = await Promise.allSettled(pending);
  const rejected = results.find((result) => result.status === 'rejected');
  return rejected === undefined ? null : (rejected as PromiseRejectedResult).reason;
}
