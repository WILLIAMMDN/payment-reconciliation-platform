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
  EvidenceCaptureSource,
  EvidenceFinalizeRequest,
  PaymentDuplicateCandidateRead,
  PaymentEvidenceRead,
  PaymentRead,
} from '../../data-access/payments-http.models';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { TransactionTrackerService } from '../../../../core/transaction/transaction-tracker.service';
import { IdempotencyTracker } from '../../../../core/idempotency/idempotency';
import { NzMessageService } from 'ng-zorro-antd/message';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { PaymentMethodBadgeComponent } from '../../../../shared/ui/payment-method-badge/payment-method-badge.component';
import { PaymentStatusBadgeComponent } from '../../../../shared/ui/payment-status-badge/payment-status-badge.component';
import { OcrResultCardComponent } from '../../ui/ocr-result-card/ocr-result-card.component';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { LocalEvidenceOcrService } from '../../data-access/local-evidence-ocr.service';
import { LocalOcrStateService } from '../../data-access/local-ocr-state.service';
import { FastReceiptOcrService } from '../../data-access/fast-receipt-ocr.service';
import { LocalOcrStatusComponent } from '../../ui/local-ocr-status/local-ocr-status.component';

export type EvidenceUploadState =
  | 'idle'
  | 'preparing'
  | 'uploading'
  | 'finalizing'
  | 'uploaded'
  | 'error';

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
  private readonly connectivity = inject(ConnectivityService);
  private readonly message = inject(NzMessageService);
  private readonly transactionTracker = inject(TransactionTrackerService);
  private readonly localOcr = inject(LocalEvidenceOcrService);
  private readonly localOcrState = inject(LocalOcrStateService);
  private readonly fastOcr = inject(FastReceiptOcrService);
  private readonly finalizeTracker = new IdempotencyTracker();

  readonly isOnline = this.connectivity.isOnline;
  readonly previewUrl = signal<string | null>(null);

  readonly paymentId = signal<string>('');
  readonly payment = signal<PaymentRead | null>(null);
  readonly duplicateCandidates = signal<readonly PaymentDuplicateCandidateRead[]>([]);
  readonly evidenceList = signal<readonly PaymentEvidenceRead[]>([]);
  readonly isLoading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);

  readonly duplicatesState = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly duplicatesErrorMessage = signal<string | null>(null);

  readonly evidenceState = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly evidenceErrorMessage = signal<string | null>(null);

  // Upload state
  readonly uploadState = signal<EvidenceUploadState>('idle');
  readonly uploadErrorMessage = signal<string | null>(null);
  readonly isUploading = computed(() =>
    ['preparing', 'uploading', 'finalizing'].includes(this.uploadState())
  );

  private selectedEvidenceFile: File | null = null;
  private selectedCaptureSource: EvidenceCaptureSource | null = null;
  private failedStage: 'put' | 'finalize' | null = null;
  private lastFinalizeCommand: {
    paymentId: string;
    idempotencyKey: string;
    payload: EvidenceFinalizeRequest;
  } | null = null;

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

    const paymentPromise = this.paymentsRepo.getPaymentById(id);
    const duplicatesPromise = this.loadDuplicatesOnly(id);
    const evidencePromise = this.loadEvidenceOnly(id);

    try {
      const paymentData = await paymentPromise;
      this.payment.set(paymentData);
    } catch (err: unknown) {
      this.errorMessage.set(getApiErrorMessage(err, 'Error al cargar los datos del pago.'));
    } finally {
      this.isLoading.set(false);
    }

    await Promise.allSettled([duplicatesPromise, evidencePromise]);
  }

  async loadDuplicatesOnly(id: string): Promise<void> {
    this.duplicatesState.set('loading');
    this.duplicatesErrorMessage.set(null);
    try {
      const candidates = await this.paymentsRepo.listDuplicateCandidates(id);
      this.duplicateCandidates.set(candidates);
      this.duplicatesState.set('loaded');
    } catch {
      this.duplicatesErrorMessage.set(
        'No pudimos consultar posibles alertas de duplicados para este cobro.'
      );
      this.duplicatesState.set('error');
    }
  }

  async loadEvidenceOnly(id: string): Promise<void> {
    this.evidenceState.set('loading');
    this.evidenceErrorMessage.set(null);
    try {
      const evidence = await this.paymentsRepo.listEvidence(id);
      this.evidenceList.set(evidence);
      this.evidenceState.set('loaded');
    } catch {
      this.evidenceErrorMessage.set(
        'No pudimos consultar el comprobante asociado a este cobro.'
      );
      this.evidenceState.set('error');
    }
  }

  retry(): void {
    const id = this.paymentId();
    if (id) {
      void this.loadPaymentDetails(id);
    }
  }

  retryDuplicates(): void {
    const id = this.paymentId();
    if (id) {
      void this.loadDuplicatesOnly(id);
    }
  }

  retryEvidence(): void {
    const id = this.paymentId();
    if (id) {
      void this.loadEvidenceOnly(id);
    }
  }

  async onFileSelected(event: Event, source: EvidenceCaptureSource): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    await this.processEvidenceUpload(file, source);
  }

  async processEvidenceUpload(
    file: File,
    source: EvidenceCaptureSource,
    analyzeLocally = true
  ): Promise<void> {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    let mimeType = file.type;
    if (mimeType === 'image/jpg') {
      mimeType = 'image/jpeg';
    }
    if (!allowedMimeTypes.includes(mimeType)) {
      this.uploadErrorMessage.set('Formato no permitido. Solo se aceptan imágenes JPG, PNG o WebP.');
      this.uploadState.set('error');
      this.message.error('Formato no permitido. Solo se aceptan imágenes JPG, PNG o WebP.');
      return;
    }

    const maxBytes = 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      this.uploadErrorMessage.set('El archivo excede el tamaño máximo permitido de 10 MiB.');
      this.uploadState.set('error');
      this.message.error('El archivo excede el tamaño máximo permitido de 10 MiB.');
      return;
    }

    this.selectedEvidenceFile = file;
    this.selectedCaptureSource = source;
    this.uploadErrorMessage.set(null);
    this.failedStage = null;

    // Show preview immediately
    const objectUrl = URL.createObjectURL(file);
    this.previewUrl.set(objectUrl);

    // Parallel Path B: Fast OCR extraction (does not wait for Path A!)
    void this.fastOcr.processReceipt(this.paymentId(), file);

    if (!this.connectivity.isOnline()) {
      this.uploadErrorMessage.set('Sin conexión. Vuelve a conectarte para subir comprobantes.');
      this.uploadState.set('error');
      this.message.warning('Sin conexión. Vuelve a conectarte para subir comprobantes.');
      return;
    }

    const endOp = this.transactionTracker.startOperation();

    try {
      // 1. Preparing (hash calculation)
      this.uploadState.set('preparing');
      const sha256 = await this.computeSha256(file);

      // 2. Uploading (intent + upload)
      this.uploadState.set('uploading');
      const intent = await this.paymentsRepo.requestUploadIntent(
        this.paymentId(),
        mimeType,
        file.size,
        source
      );

      try {
        await this.paymentsRepo.uploadToPresignedUrl(
          intent.upload_url,
          file,
          mimeType,
          intent.upload_fields,
          intent.required_headers
        );
      } catch (putErr) {
        this.failedStage = 'put';
        throw putErr;
      }

      // 3. Finalizing
      this.uploadState.set('finalizing');
      const idempotencyKey = this.finalizeTracker.refreshKey();
      const finalizePayload: EvidenceFinalizeRequest = {
        storage_key: intent.storage_key,
        sha256,
        mime_type: mimeType,
        size_bytes: file.size,
        evidence_type: 'PAYMENT_RECEIPT',
        capture_source: source,
        captured_at: new Date().toISOString(),
      };
      this.lastFinalizeCommand = {
        paymentId: this.paymentId(),
        idempotencyKey,
        payload: finalizePayload,
      };

      try {
        const evidence = await this.paymentsRepo.finalizeEvidence(
          this.paymentId(),
          finalizePayload,
          idempotencyKey
        );

        this.localOcrState.attachEvidence(this.paymentId(), evidence.id);
        this.uploadState.set('uploaded');
        this.message.success('Comprobante adjuntado con éxito.');
        // Refresh evidence list
        await this.loadEvidenceOnly(this.paymentId());
      } catch (finErr) {
        this.failedStage = 'finalize';
        throw finErr;
      }
    } catch (err: unknown) {
      this.uploadState.set('error');
      const msg = getApiErrorMessage(
        err,
        this.failedStage === 'finalize'
          ? 'Error al guardar el comprobante.'
          : 'Error al subir el comprobante de pago.'
      );
      this.uploadErrorMessage.set(msg);
      this.message.error(msg);
    } finally {
      endOp();
    }
  }

  async retryUpload(): Promise<void> {
    if (!this.selectedEvidenceFile || !this.selectedCaptureSource) return;

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Vuelve a conectarte para subir comprobantes.');
      return;
    }

    if (this.failedStage === 'finalize' && this.lastFinalizeCommand) {
      // Reintentar finalize usando EXACTAMENTE el mismo body y la misma Idempotency-Key
      const stored = this.lastFinalizeCommand;
      const endOp = this.transactionTracker.startOperation();
      this.uploadState.set('finalizing');
      this.uploadErrorMessage.set(null);

      try {
        const evidence = await this.paymentsRepo.finalizeEvidence(
          stored.paymentId,
          stored.payload,
          stored.idempotencyKey
        );

        this.localOcrState.attachEvidence(stored.paymentId, evidence.id);
        this.uploadState.set('uploaded');
        this.message.success('Comprobante adjuntado con éxito.');
        await this.loadEvidenceOnly(this.paymentId());
      } catch (err: unknown) {
        this.uploadState.set('error');
        const msg = getApiErrorMessage(err, 'Error al guardar el comprobante.');
        this.uploadErrorMessage.set(msg);
        this.message.error(msg);
      } finally {
        endOp();
      }
    } else {
      await this.processEvidenceUpload(
        this.selectedEvidenceFile,
        this.selectedCaptureSource,
        false
      );
    }
  }

  private async computeSha256(file: File): Promise<string> {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  formatDuplicateSignal(signal: string): string {
    switch (signal) {
      case 'IDENTICAL_EVIDENCE_SHA':
        return 'Comprobante duplicado (mismo archivo subido previamente)';
      case 'SAME_OPERATION_CODE':
        return 'Mismo código de operación registrado previamente';
      case 'SAME_AMOUNT':
        return 'Mismo importe cobrado';
      case 'SAME_METHOD':
        return 'Mismo medio o canal de cobro';
      case 'SAME_CURRENCY':
        return 'Misma moneda registrada';
      case 'NEAR_OCCURRED_AT':
        return 'Horario de transacción cercano';
      case 'SAME_RECIPIENT':
        return 'Mismo destinatario / titular';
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
      case 'ACTIVE':
        return 'Alerta activa';
      case 'SUPERSEDED':
        return 'Superada por versión posterior';
      default:
        return 'Alerta de duplicado';
    }
  }

  formatPaymentDuplicateStatus(status: string): string {
    switch (status) {
      case 'POSSIBLE_DUPLICATE':
        return 'Posible duplicado';
      case 'CONFIRMED_DUPLICATE':
        return 'Duplicado confirmado';
      case 'RESOLVED_NOT_DUPLICATE':
        return 'Aclarado (no es duplicado)';
      case 'NONE':
      default:
        return 'Sin alertas';
    }
  }
}
