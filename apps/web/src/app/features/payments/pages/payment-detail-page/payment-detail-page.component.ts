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

import { PaymentsRepository } from '../../data-access/payments.repository';
import {
  PaymentDuplicateCandidateRead,
  PaymentEvidenceRead,
  PaymentRead,
} from '../../data-access/payments-http.models';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { OcrResultCardComponent } from '../../ui/ocr-result-card/ocr-result-card.component';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';

@Component({
  selector: 'app-payment-detail-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    NzIconDirective,
    MoneyDisplayComponent,
    PaymentMethodBadgeComponent,
    PaymentStatusBadgeComponent,
    OcrResultCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payment-detail-page.component.html',
  styleUrl: './payment-detail-page.component.css',
})
export class PaymentDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly businessContext = inject(BusinessContextService);

  readonly paymentId = signal<string>('');
  readonly payment = signal<PaymentRead | null>(null);
  readonly duplicateCandidates = signal<readonly PaymentDuplicateCandidateRead[]>([]);
  readonly evidenceList = signal<readonly PaymentEvidenceRead[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);

  readonly canReviewEvidence = computed(() =>
    this.businessContext.hasPermission('review_payment_evidence')
  );

  readonly isDigital = computed(() => {
    const p = this.payment();
    return p ? p.method !== 'CASH' : false;
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('paymentId');
    if (!id) {
      void this.router.navigate(['/payments']);
      return;
    }
    this.paymentId.set(id);
    void this.loadPaymentDetails(id);
  }

  async loadPaymentDetails(id: string): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    try {
      const [paymentData, candidates, evidence] = await Promise.all([
        this.paymentsRepo.getPaymentById(id),
        this.paymentsRepo.listDuplicateCandidates(id).catch(() => []),
        this.paymentsRepo.listEvidence(id).catch(() => []),
      ]);

      this.payment.set(paymentData);
      this.duplicateCandidates.set(candidates);
      this.evidenceList.set(evidence);
    } catch (err: unknown) {
      this.errorMessage.set(getApiErrorMessage(err, 'Error al cargar los datos del pago.'));
    } finally {
      this.isLoading.set(false);
    }
  }

  retry(): void {
    const id = this.paymentId();
    if (id) {
      void this.loadPaymentDetails(id);
    }
  }

  formatDuplicateSignal(signal: string): string {
    switch (signal) {
      case 'IDENTICAL_EVIDENCE_SHA':
        return 'Comprobante duplicado (mismo archivo utilizado previamente)';
      case 'SAME_CODE_AND_AMOUNT':
      case 'MATCHING_AMOUNT_AND_CODE':
        return 'Mismo código de operación y monto registrado previamente';
      case 'SUSPECTED_DUPLICATE':
        return 'Posible pago duplicado detectado';
      default:
        return 'Coincidencia detectada con otra transacción';
    }
  }

  formatDuplicateStatus(status: string): string {
    switch (status) {
      case 'SUSPECTED_DUPLICATE':
      case 'POTENTIAL_DUPLICATE':
        return 'En revisión por sospecha de duplicado';
      case 'CONFIRMED_DUPLICATE':
        return 'Duplicado confirmado';
      case 'RESOLVED_VALID':
        return 'Aclarado como válido';
      case 'DISMISSED':
        return 'Descartado';
      default:
        return 'Sin alertas';
    }
  }
}
