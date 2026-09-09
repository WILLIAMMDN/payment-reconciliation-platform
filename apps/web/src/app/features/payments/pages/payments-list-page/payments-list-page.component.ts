import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { PaymentsRepository } from '../../data-access/payments.repository';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { isDigitalMethod } from '../../domain/payment.model';

import { formatBigIntToExactMoney, parseExactMoneyToBigInt } from '../../../../shared/domain/money';

@Component({
  selector: 'app-payments-list-page',
  standalone: true,
  imports: [
    DatePipe,
    RouterLink,
    NzTableModule,
    NzIconDirective,
    MoneyDisplayComponent,
    PaymentMethodBadgeComponent,
    PaymentStatusBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payments-list-page.component.html',
  styleUrl: './payments-list-page.component.css',
})
export class PaymentsListPageComponent {
  private readonly paymentsRepo = inject(PaymentsRepository);

  readonly allPayments = this.paymentsRepo.getPayments();
  readonly filterType = signal<'ALL' | 'CASH' | 'DIGITAL'>('ALL');

  readonly filteredPayments = computed(() => {
    const list = this.allPayments();
    const type = this.filterType();

    if (type === 'CASH') {
      return list.filter((p) => p.method === 'CASH');
    }
    if (type === 'DIGITAL') {
      return list.filter((p) => isDigitalMethod(p.method));
    }
    return list;
  });

  readonly totalAmount = computed(() => {
    const list = this.filteredPayments();
    const total = list.reduce(
      (acc, p) => acc + (p.amount ? parseExactMoneyToBigInt(p.amount) : 0n),
      0n
    );
    return formatBigIntToExactMoney(total);
  });

  readonly totalCount = computed(() => this.filteredPayments().length);
}
