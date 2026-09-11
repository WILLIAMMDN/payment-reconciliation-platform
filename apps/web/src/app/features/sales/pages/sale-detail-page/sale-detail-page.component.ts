import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { SalesRepository } from '../../data-access/sales.repository';
import { Sale } from '../../domain/sale.model';
import { PaymentsRepository } from '../../../payments/data-access/payments.repository';
import { Payment } from '../../../payments/domain/payment.model';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';

@Component({
  selector: 'app-sale-detail-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    NzIconDirective,
    MoneyDisplayComponent,
    PaymentMethodBadgeComponent,
    PaymentStatusBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sale-detail-page.component.html',
  styleUrl: './sale-detail-page.component.css',
})
export class SaleDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly salesRepo = inject(SalesRepository);
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly businessContext = inject(BusinessContextService);

  readonly saleId = signal<string>('');
  readonly sale = signal<Sale | null>(null);
  readonly isLoading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly isForbidden = signal<boolean>(false);

  // Associated payments from local reactive payments store
  readonly relatedPayments = computed<readonly Payment[]>(() => {
    const s = this.sale();
    if (!s) return [];
    const id = s.id;
    const num = s.saleNumber;
    return this.paymentsRepo.getPayments()().filter(
      (p) => p.saleId === id || p.saleNumber === num
    );
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('saleId');
    if (!id) {
      void this.router.navigate(['/sales']);
      return;
    }
    this.saleId.set(id);
    void this.loadSale(id);
  }

  async loadSale(saleId: string): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.isForbidden.set(false);

    try {
      const result = await this.salesRepo.getSaleById(saleId);
      this.sale.set(result);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 403) {
        this.isForbidden.set(true);
        this.errorMessage.set(
          'Tu rol actual no tiene permisos para auditar el detalle financiero de esta venta (VIEW_FINANCIAL_AUDIT).'
        );
      } else {
        this.errorMessage.set(getApiErrorMessage(err, 'Error al cargar la venta solicitada.'));
      }
    } finally {
      this.isLoading.set(false);
    }
  }

  retry(): void {
    const id = this.saleId();
    if (id) {
      void this.loadSale(id);
    }
  }
}
