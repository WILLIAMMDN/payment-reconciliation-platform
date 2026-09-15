import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { PaymentsRepository } from '../../data-access/payments.repository';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { isDigitalMethod } from '../../domain/payment.model';
import { OcrResultCardComponent } from '../../ui/ocr-result-card/ocr-result-card.component';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { ResidentReadOptions } from '../../../../core/cache/resident-resource';

import { formatBigIntToExactMoney, parseExactMoneyToBigInt } from '../../../../shared/domain/money';

import { CaptureOrchestratorService } from '../../data-access/capture-orchestrator.service';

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
    OcrResultCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payments-list-page.component.html',
  styleUrl: './payments-list-page.component.css',
})
export class PaymentsListPageComponent implements OnInit {
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly captureOrchestrator = inject(CaptureOrchestratorService);

  readonly allPayments = this.paymentsRepo.getPayments();
  readonly pendingCaptureCount = this.captureOrchestrator.pendingCount;
  readonly filterType = signal<'ALL' | 'CASH' | 'DIGITAL'>('ALL');
  readonly selectedPaymentId = signal<string | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly isDigitalMethod = isDigitalMethod;

  ngOnInit(): void {
    void this.syncPayments();
  }

  /** Explicit user refresh: always revalidate against the server. */
  async loadPayments(): Promise<void> {
    await this.syncPayments({ force: true });
  }

  /**
   * Reuses the resident payments of the active business so navigating back to
   * the list paints immediately, revalidating only when missing or stale.
   */
  private async syncPayments(options: ResidentReadOptions = {}): Promise<void> {
    const read = this.paymentsRepo.ensurePaymentsLoaded(options);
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
      this.errorMessage.set(getApiErrorMessage(err, 'Error al consultar el historial de pagos'));
    } finally {
      this.isLoading.set(false);
    }
  }

  toggleOcrView(paymentId: string): void {
    this.selectedPaymentId.update((curr) => (curr === paymentId ? null : paymentId));
  }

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
