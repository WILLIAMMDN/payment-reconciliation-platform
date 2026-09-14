import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzTableModule } from 'ng-zorro-antd/table';

import { SalesRepository } from '../../data-access/sales.repository';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { PaymentMethod } from '../../../payments/domain/payment.model';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { ResidentReadOptions } from '../../../../core/cache/resident-resource';

import { formatBigIntToExactMoney, parseExactMoneyToBigInt } from '../../../../shared/domain/money';

@Component({
  selector: 'app-sales-list-page',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    NzIconDirective,
    NzTableModule,
    MoneyDisplayComponent,
    PaymentMethodBadgeComponent,
    PaymentStatusBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sales-list-page.component.html',
  styleUrl: './sales-list-page.component.css',
})
export class SalesListPageComponent implements OnInit {
  private readonly salesRepo = inject(SalesRepository);

  readonly allSales = this.salesRepo.getSales();
  readonly selectedFilter = signal<'ALL' | PaymentMethod>('ALL');
  /** Full-page loading. Only when there is nothing resident to render. */
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    void this.syncSales();
  }

  /** Explicit user refresh: always revalidate against the server. */
  async loadSales(): Promise<void> {
    await this.syncSales({ force: true });
  }

  /**
   * Reuses the resident sales of the active business so navigating back to the
   * list paints immediately, revalidating only when missing or stale.
   */
  private async syncSales(options: ResidentReadOptions = {}): Promise<void> {
    const read = this.salesRepo.ensureSalesLoaded(options);
    if (!read.revalidating) {
      this.errorMessage.set(null);
      return;
    }

    if (!read.servedFromCache) {
      this.isLoading.set(true);
      this.errorMessage.set(null);
    }

    try {
      await read.settled;
      this.errorMessage.set(null);
    } catch (err: unknown) {
      this.errorMessage.set(getApiErrorMessage(err, 'Error al consultar el historial de ventas'));
    } finally {
      this.isLoading.set(false);
    }
  }

  readonly filteredSales = computed(() => {
    const filter = this.selectedFilter();
    const sales = this.allSales();
    if (filter === 'ALL') return sales;
    return sales.filter((s) => s.primaryPaymentMethod === filter);
  });

  readonly totalAmount = computed(() => {
    const sales = this.filteredSales();
    const total = sales.reduce(
      (acc, s) => acc + (s.totalAmount ? parseExactMoneyToBigInt(s.totalAmount) : 0n),
      0n
    );
    return formatBigIntToExactMoney(total);
  });
}
