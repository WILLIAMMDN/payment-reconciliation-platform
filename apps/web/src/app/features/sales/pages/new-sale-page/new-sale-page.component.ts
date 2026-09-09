import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { SalesRepository } from '../../data-access/sales.repository';
import { PaymentsRepository } from '../../../payments/data-access/payments.repository';
import { PaymentMethod } from '../../../payments/domain/payment.model';
import {
  formatExactMoneyDisplay,
  normalizeMoneyInput,
  parseExactMoneyToBigInt,
} from '../../../../shared/domain/money';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { IdempotencyTracker } from '../../../../core/idempotency/idempotency';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { CashPaymentRead } from '../../../payments/data-access/payments-http.models';

export type MutationState = 'idle' | 'loading' | 'success' | 'error';

@Component({
  selector: 'app-new-sale-page',
  standalone: true,
  imports: [
    RouterLink,
    FormsModule,
    NzIconDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './new-sale-page.component.html',
  styleUrl: './new-sale-page.component.css',
})
export class NewSalePageComponent {
  private readonly salesRepo = inject(SalesRepository);
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly router = inject(Router);
  private readonly message = inject(NzMessageService);

  // Shift state
  readonly isShiftOpen = this.shiftContext.isShiftOpen;
  readonly currentShift = this.shiftContext.currentShift;
  readonly isOpeningShift = signal<boolean>(false);

  // Form input signals
  readonly amountInput = signal<string>('25.00');
  readonly selectedMethod = signal<PaymentMethod>('YAPE');
  readonly customerNote = signal<string>('');
  readonly reference = signal<string>('');
  readonly cashierName = signal<string>('Cajero Principal');

  // Mutation and Idempotency states
  readonly saleState = signal<MutationState>('idle');
  readonly paymentState = signal<MutationState>('idle');
  readonly saleErrorMessage = signal<string | null>(null);
  readonly paymentErrorMessage = signal<string | null>(null);

  readonly createdSaleContext = signal<{
    readonly id: string;
    readonly saleNumber: string;
    readonly totalAmount: string;
    readonly currency: string;
  } | null>(null);
  readonly recordedPayment = signal<CashPaymentRead | null>(null);

  private readonly saleIdempotency = new IdempotencyTracker();
  private readonly paymentIdempotency = new IdempotencyTracker();

  readonly quickAmounts = [10, 20, 25, 50, 100] as const;

  readonly paymentMethods: readonly {
    readonly key: PaymentMethod;
    readonly label: string;
    readonly icon: string;
  }[] = [
    { key: 'CASH', label: 'Efectivo', icon: 'dollar' },
    { key: 'YAPE', label: 'Yape', icon: 'mobile' },
    { key: 'PLIN', label: 'Plin', icon: 'mobile' },
    { key: 'CARD', label: 'Tarjeta', icon: 'credit-card' },
    { key: 'BANK_TRANSFER', label: 'Transferencia', icon: 'bank' },
  ];

  readonly normalizedAmount = computed(() => normalizeMoneyInput(this.amountInput()));

  readonly isValidAmount = computed(() => {
    const norm = this.normalizedAmount();
    if (!norm) return false;
    try {
      return parseExactMoneyToBigInt(norm) > 0n;
    } catch {
      return false;
    }
  });

  readonly formattedPreview = computed(() => {
    const norm = this.normalizedAmount();
    if (!norm) return 'S/ 0.00';
    return formatExactMoneyDisplay(norm);
  });

  readonly isSubmitting = computed(() =>
    this.saleState() === 'loading' || this.paymentState() === 'loading'
  );

  constructor() {
    // Check current shift status on page load
    this.shiftContext.loadCurrentShift().subscribe();
  }

  setQuickAmount(amount: number): void {
    this.amountInput.set(amount.toFixed(2));
  }

  selectMethod(method: PaymentMethod): void {
    this.selectedMethod.set(method);
  }

  async openShiftQuick(): Promise<void> {
    this.isOpeningShift.set(true);
    try {
      await firstValueFrom(this.shiftContext.openShift('150.00'));
      this.message.success('Caja abierta exitosamente con saldo inicial S/ 150.00');
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Error al abrir la caja.');
      this.message.error(msg);
    } finally {
      this.isOpeningShift.set(false);
    }
  }

  async submitSale(isRetry: boolean = false): Promise<void> {
    if (!this.isShiftOpen()) {
      this.message.warning('Debes abrir caja primero antes de registrar una venta.');
      return;
    }

    if (!this.isValidAmount() || this.isSubmitting()) {
      return;
    }

    this.saleState.set('loading');
    this.saleErrorMessage.set(null);

    const idempotencyKey = isRetry
      ? this.saleIdempotency.getKeyForRetry()
      : this.saleIdempotency.refreshKey();

    const normAmount = this.normalizedAmount() || '0.00';

    try {
      const sale = await this.salesRepo.createSale(
        {
          totalAmount: normAmount,
          paymentMethod: this.selectedMethod(),
          cashierName: this.cashierName(),
          customerNote: this.customerNote().trim() || undefined,
          reference: this.reference().trim() || undefined,
        },
        idempotencyKey
      );

      const saleContext = {
        id: sale.id,
        saleNumber: sale.saleNumber,
        totalAmount: sale.totalAmount,
        currency: sale.currency || 'PEN',
      };
      this.createdSaleContext.set(saleContext);
      this.saleState.set('success');
      this.message.success(`Venta #${sale.saleNumber} registrada exitosamente (RECORDED)`);

      // If method is cash, proceed to real cash payment
      if (this.selectedMethod() === 'CASH') {
        await this.executeCashPayment(
          saleContext.id,
          saleContext.saleNumber,
          saleContext.totalAmount,
          saleContext.currency,
          false
        );
      } else {
        await this.router.navigate(['/sales']);
      }
    } catch (err: unknown) {
      this.saleState.set('error');
      const errorMsg = getApiErrorMessage(err, 'Error al registrar la venta.');
      this.saleErrorMessage.set(errorMsg);
      this.message.error(errorMsg);
    }
  }

  async executeCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    isRetry: boolean = false
  ): Promise<void> {
    this.paymentState.set('loading');
    this.paymentErrorMessage.set(null);

    const idempotencyKey = isRetry
      ? this.paymentIdempotency.getKeyForRetry()
      : this.paymentIdempotency.refreshKey();

    try {
      await this.paymentsRepo.recordCashPayment(
        saleId,
        saleNumber,
        amount,
        currency,
        idempotencyKey
      );

      this.paymentState.set('success');
      // Invariant: Copy strictly says "Pago en efectivo registrado"
      this.message.success(`Pago en efectivo registrado por ${formatExactMoneyDisplay(amount, currency)}`);
      await this.router.navigate(['/sales']);
    } catch (err: unknown) {
      this.paymentState.set('error');
      const errorMsg = getApiErrorMessage(err, 'Error al registrar el pago en efectivo.');
      this.paymentErrorMessage.set(errorMsg);
      this.message.error(errorMsg);
    }
  }

  async retrySale(): Promise<void> {
    await this.submitSale(true);
  }

  async retryPayment(): Promise<void> {
    const sale = this.createdSaleContext();
    if (!sale) return;
    await this.executeCashPayment(sale.id, sale.saleNumber, sale.totalAmount, sale.currency, true);
  }
}
