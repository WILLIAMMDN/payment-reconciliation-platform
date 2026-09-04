import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { SalesRepository } from '../../data-access/sales.repository';
import { PaymentMethod } from '../../../payments/domain/payment.model';
import { formatMinorUnits, toMinorUnits } from '../../../../shared/domain/money';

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
  private readonly router = inject(Router);
  private readonly message = inject(NzMessageService);

  readonly amountInput = signal<string>('25.00'); // Default matching scenario
  readonly selectedMethod = signal<PaymentMethod>('YAPE'); // Default matching scenario
  readonly customerNote = signal<string>('');
  readonly reference = signal<string>('');
  readonly cashierName = signal<string>('Cajero Principal');
  readonly isSubmitting = signal<boolean>(false);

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

  readonly parsedMinorUnits = computed(() => toMinorUnits(this.amountInput()));

  readonly isValidAmount = computed(() => this.parsedMinorUnits() > 0);

  readonly formattedPreview = computed(() =>
    formatMinorUnits(this.parsedMinorUnits())
  );

  setQuickAmount(amount: number): void {
    this.amountInput.set(amount.toFixed(2));
  }

  selectMethod(method: PaymentMethod): void {
    this.selectedMethod.set(method);
  }

  async submitSale(): Promise<void> {
    if (!this.isValidAmount() || this.isSubmitting()) return;

    this.isSubmitting.set(true);
    try {
      const sale = await this.salesRepo.createSale({
        amountMinor: this.parsedMinorUnits(),
        paymentMethod: this.selectedMethod(),
        cashierName: this.cashierName(),
        customerNote: this.customerNote().trim() || undefined,
        reference: this.reference().trim() || undefined,
      });

      this.message.success(
        `Venta #${sale.saleNumber} por ${this.formattedPreview()} registrada exitosamente`
      );

      await this.router.navigate(['/sales']);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Error al registrar la venta';
      this.message.error(errorMsg);
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
