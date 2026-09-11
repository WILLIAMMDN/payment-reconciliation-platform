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
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    void this.loadSales();
  }

  async loadSales(): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      await this.salesRepo.loadSales();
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
