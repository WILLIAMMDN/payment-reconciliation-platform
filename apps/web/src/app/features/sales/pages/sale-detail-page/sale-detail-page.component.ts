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
import { firstValueFrom } from 'rxjs';

import { SalesRepository } from '../../data-access/sales.repository';
import { Sale } from '../../domain/sale.model';
import { SalesApiService } from '../../data-access/sales-api.service';
import { PaymentRead } from '../../../payments/data-access/payments-http.models';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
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
  private readonly salesApi = inject(SalesApiService);

  readonly saleId = signal<string>('');
  readonly sale = signal<Sale | null>(null);
  readonly relatedPayments = signal<readonly PaymentRead[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly isForbidden = signal<boolean>(false);

  readonly paymentsState = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly paymentsErrorMessage = signal<string | null>(null);

  readonly primaryMethod = computed(() => {
    const list = this.relatedPayments();
    if (list.length > 0) {
      return list[0].method;
    }
    return this.sale()?.primaryPaymentMethod ?? null;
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

    const salePromise = this.salesRepo.getSaleById(saleId);
    const paymentsPromise = this.loadPaymentsOnly(saleId);

    try {
      const saleResult = await salePromise;
      this.sale.set(saleResult);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 403) {
        this.isForbidden.set(true);
        this.errorMessage.set('No tienes permisos para consultar los detalles de esta venta.');
      } else {
        this.errorMessage.set(getApiErrorMessage(err, 'Error al cargar la venta solicitada.'));
      }
    } finally {
      this.isLoading.set(false);
    }

    await paymentsPromise;
  }

  async loadPaymentsOnly(saleId: string): Promise<void> {
    this.paymentsState.set('loading');
    this.paymentsErrorMessage.set(null);
    try {
      const payments = await firstValueFrom(this.salesApi.listSalePayments(saleId));
      this.relatedPayments.set(payments);
      this.paymentsState.set('loaded');
    } catch {
      this.paymentsErrorMessage.set('No pudimos consultar los cobros vinculados a esta venta.');
      this.paymentsState.set('error');
    }
  }

  retry(): void {
    const id = this.saleId();
    if (id) {
      void this.loadSale(id);
    }
  }

  retryPayments(): void {
    const id = this.saleId();
    if (id) {
      void this.loadPaymentsOnly(id);
    }
  }
}
