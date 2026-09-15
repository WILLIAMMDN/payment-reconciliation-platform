import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SlicePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { SalesRepository } from '../../data-access/sales.repository';
import { PaymentsRepository } from '../../../payments/data-access/payments.repository';
import { Payment } from '../../../payments/domain/payment.model';
import {
  EvidenceCaptureSource,
  EvidenceFinalizeRequest,
  EvidenceUploadIntentResponse,
  PaymentEvidenceRead,
  PaymentMethod,
} from '../../../payments/data-access/payments-http.models';
import {
  formatExactMoneyDisplay,
  normalizeMoneyInput,
  parseExactMoneyToBigInt,
} from '../../../../shared/domain/money';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { IdempotencyTracker } from '../../../../core/idempotency/idempotency';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { TransactionTrackerService } from '../../../../core/transaction/transaction-tracker.service';
import { OcrResultCardComponent } from '../../../payments/ui/ocr-result-card/ocr-result-card.component';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { APP_CONFIG } from '../../../../core/config/app-config.token';
import { LocalEvidenceOcrService } from '../../../payments/data-access/local-evidence-ocr.service';
import { LocalOcrStateService } from '../../../payments/data-access/local-ocr-state.service';
import { FastReceiptOcrService } from '../../../payments/data-access/fast-receipt-ocr.service';
import { CaptureQueueRepository } from '../../../payments/data-access/capture-queue.repository';

export type MutationState = 'idle' | 'loading' | 'success' | 'error';
export type EvidenceUploadState =
  | 'idle'
  | 'preparing'
  | 'uploading'
  | 'finalizing'
  | 'uploaded'
  | 'error';

@Component({
  selector: 'app-new-sale-page',
  standalone: true,
  imports: [
    RouterLink,
    FormsModule,
    SlicePipe,
    NzIconDirective,
    OcrResultCardComponent,
    MoneyDisplayComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './new-sale-page.component.html',
  styleUrl: './new-sale-page.component.css',
})
export class NewSalePageComponent {
  private readonly salesRepo = inject(SalesRepository);
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly businessContext = inject(BusinessContextService);
  private readonly router = inject(Router);
  private readonly message = inject(NzMessageService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly transactionTracker = inject(TransactionTrackerService);
  private readonly config = inject(APP_CONFIG, { optional: true });
  private readonly localOcr = inject(LocalEvidenceOcrService);
  private readonly localOcrState = inject(LocalOcrStateService);
  private readonly fastOcr = inject(FastReceiptOcrService);
  private readonly captureQueueRepo = inject(CaptureQueueRepository, { optional: true });

  readonly isOnline = this.connectivity.isOnline;
  readonly previewUrl = signal<string | null>(null);

  // Shift state
  readonly isShiftOpen = this.shiftContext.isShiftOpen;
  readonly currentShift = this.shiftContext.currentShift;
  readonly canProvision = computed(() => {
    if (this.businessContext.activeBusiness()) {
      return (
        this.businessContext.hasPermission('create_branch') &&
        this.businessContext.hasPermission('create_register')
      );
    }
    return this.config?.devContext?.role !== 'WORKER';
  });
  readonly noRegisterAssigned = this.shiftContext.noRegisterAssigned;
  readonly canOpenShift = computed(() => {
    if (this.shiftContext.noRegisterAssigned()) {
      return false;
    }
    if (this.businessContext.activeBusiness()) {
      return this.businessContext.hasPermission('open_shift');
    }
    return this.config?.devContext?.role !== 'WORKER';
  });
  readonly isOpeningShift = signal<boolean>(false);
  readonly showOpenShiftModal = signal<boolean>(false);
  readonly openingCashInput = signal<string>('');
  readonly openShiftError = signal<string | null>(null);
  readonly normalizedOpeningCash = computed(() => normalizeMoneyInput(this.openingCashInput()));
  readonly isValidOpeningCash = computed(() => {
    const raw = this.openingCashInput().trim();
    if (!raw) return false;
    const norm = this.normalizedOpeningCash();
    if (norm === null || norm === '') return false;
    try {
      return parseExactMoneyToBigInt(norm) >= 0n;
    } catch {
      return false;
    }
  });

  // Form input signals
  readonly amountInput = signal<string>('25.00');
  readonly selectedMethod = signal<PaymentMethod>('YAPE');
  readonly customerNote = signal<string>('');
  readonly reference = signal<string>('');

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
  readonly recordedPayment = signal<Payment | null>(null);

  // Evidence upload state
  readonly evidenceState = signal<EvidenceUploadState>('idle');
  readonly evidenceErrorMessage = signal<string | null>(null);
  readonly uploadedEvidence = signal<PaymentEvidenceRead | null>(null);

  // Cached state for retry (Section 36)
  private selectedEvidenceFile: File | null = null;
  private selectedCaptureSource: EvidenceCaptureSource | null = null;
  private currentUploadIntent: EvidenceUploadIntentResponse | null = null;
  private computedSha256: string | null = null;
  private failedStage: 'put' | 'finalize' | null = null;
  private lastFinalizeCommand: {
    readonly paymentId: string;
    readonly idempotencyKey: string;
    readonly payload: EvidenceFinalizeRequest;
  } | null = null;

  private readonly saleIdempotency = new IdempotencyTracker();
  private readonly paymentIdempotency = new IdempotencyTracker();
  private readonly finalizeIdempotency = new IdempotencyTracker();

  readonly quickAmounts = [10, 20, 25, 50, 100] as const;

  readonly paymentMethods: readonly {
    readonly key: PaymentMethod;
    readonly label: string;
    readonly icon: string;
  }[] = [
    { key: 'CASH', label: 'Efectivo', icon: 'dollar' },
    { key: 'YAPE', label: 'Yape', icon: 'mobile' },
    { key: 'PLIN', label: 'Plin', icon: 'mobile' },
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
    const businessId = this.businessContext.activeBusinessId();
    if (businessId) {
      this.shiftContext.initShiftForBusiness(businessId, this.canProvision()).subscribe();
    }
  }

  setQuickAmount(amount: number): void {
    this.amountInput.set(amount.toFixed(2));
  }

  selectMethod(method: PaymentMethod): void {
    this.selectedMethod.set(method);
  }

  openShiftDialog(): void {
    if (this.shiftContext.noRegisterAssigned() || !this.shiftContext.activeRegisterId()) {
      this.message.warning('No hay una caja asignada o configurada para este negocio.');
      return;
    }
    if (!this.canOpenShift()) {
      this.message.warning('Tu rol no tiene permisos para abrir turno.');
      return;
    }
    this.openingCashInput.set('');
    this.openShiftError.set(null);
    this.showOpenShiftModal.set(true);
  }

  closeShiftDialog(): void {
    this.showOpenShiftModal.set(false);
    this.openShiftError.set(null);
  }

  async confirmOpenShift(): Promise<void> {
    if (!this.canOpenShift() || this.isOpeningShift() || !this.isValidOpeningCash()) return;

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para abrir turno necesitas estar en línea.');
      return;
    }

    const norm = this.normalizedOpeningCash() || '0.00';
    this.isOpeningShift.set(true);
    this.openShiftError.set(null);
    try {
      await firstValueFrom(this.shiftContext.openShift(norm));
      this.message.success(`Caja abierta exitosamente con saldo inicial S/ ${norm}`);
      this.showOpenShiftModal.set(false);
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Error al abrir la caja.');
      this.openShiftError.set(msg);
      this.message.error(msg);
    } finally {
      this.isOpeningShift.set(false);
    }
  }

  async openShiftQuick(): Promise<void> {
    this.openShiftDialog();
  }

  resetSaleForm(): void {
    const paymentId = this.recordedPayment()?.id;
    if (paymentId) {
      this.localOcrState.clearPayment(paymentId);
      this.fastOcr.clearSession(paymentId);
    }
    const currentUrl = this.previewUrl();
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      this.previewUrl.set(null);
    }
    this.createdSaleContext.set(null);
    this.recordedPayment.set(null);
    this.uploadedEvidence.set(null);
    this.saleState.set('idle');
    this.paymentState.set('idle');
    this.evidenceState.set('idle');
    this.saleErrorMessage.set(null);
    this.paymentErrorMessage.set(null);
    this.evidenceErrorMessage.set(null);
    this.amountInput.set('25.00');
    this.customerNote.set('');
    this.reference.set('');
    this.selectedMethod.set('YAPE');
    this.selectedEvidenceFile = null;
    this.selectedCaptureSource = null;
    this.currentUploadIntent = null;
    this.computedSha256 = null;
    this.failedStage = null;
    this.lastFinalizeCommand = null;
    this.saleIdempotency.refreshKey();
    this.paymentIdempotency.refreshKey();
    this.finalizeIdempotency.refreshKey();
  }

  async submitSale(isRetry: boolean = false): Promise<void> {
    if (!this.isShiftOpen()) {
      this.message.warning('Debes abrir caja primero antes de registrar una venta.');
      return;
    }

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }

    if (!this.isValidAmount() || this.isSubmitting()) {
      return;
    }

    const endOp = this.transactionTracker.startOperation();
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

      if (this.selectedMethod() === 'CASH') {
        await this.executeCashPayment(
          saleContext.id,
          saleContext.saleNumber,
          saleContext.totalAmount,
          saleContext.currency,
          false
        );
      } else {
        await this.executeDigitalPayment(
          saleContext.id,
          saleContext.saleNumber,
          saleContext.totalAmount,
          saleContext.currency,
          this.selectedMethod(),
          false
        );
      }
    } catch (err: unknown) {
      this.saleState.set('error');
      const errorMsg = getApiErrorMessage(err, 'Error al registrar la venta.');
      this.saleErrorMessage.set(errorMsg);
      this.message.error(errorMsg);
    } finally {
      endOp();
    }
  }

  async executeCashPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    isRetry: boolean = false
  ): Promise<void> {
    if (!this.connectivity.isOnline()) {
      this.paymentState.set('error');
      this.paymentErrorMessage.set('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }

    const endOp = this.transactionTracker.startOperation();
    this.paymentState.set('loading');
    this.paymentErrorMessage.set(null);

    const idempotencyKey = isRetry
      ? this.paymentIdempotency.getKeyForRetry()
      : this.paymentIdempotency.refreshKey();

    try {
      const payment = await this.paymentsRepo.recordCashPayment(
        saleId,
        saleNumber,
        amount,
        currency,
        idempotencyKey
      );

      this.paymentState.set('success');
      this.recordedPayment.set(payment);
      // Invariant: Copy strictly says "Pago en efectivo registrado"
      this.message.success(`Pago en efectivo registrado por ${formatExactMoneyDisplay(amount, currency)}`);
    } catch (err: unknown) {
      this.paymentState.set('error');
      const errorMsg = getApiErrorMessage(err, 'Error al registrar el pago en efectivo.');
      this.paymentErrorMessage.set(errorMsg);
      this.message.error(errorMsg);
    } finally {
      endOp();
    }
  }

  async executeDigitalPayment(
    saleId: string,
    saleNumber: string,
    amount: string,
    currency: string,
    method: PaymentMethod,
    isRetry: boolean = false
  ): Promise<void> {
    if (!this.connectivity.isOnline()) {
      this.paymentState.set('error');
      this.paymentErrorMessage.set('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }

    const endOp = this.transactionTracker.startOperation();
    this.paymentState.set('loading');
    this.paymentErrorMessage.set(null);

    const idempotencyKey = isRetry
      ? this.paymentIdempotency.getKeyForRetry()
      : this.paymentIdempotency.refreshKey();

    try {
      const payment = await this.paymentsRepo.recordPayment(
        saleId,
        saleNumber,
        amount,
        currency,
        method,
        idempotencyKey
      );

      this.paymentState.set('success');
      this.recordedPayment.set(payment);
      // Invariant: Copy strictly says "Pago digital registrado" (NEVER "confirmado" or "fondos verificados")
      this.message.success('Pago digital registrado');
    } catch (err: unknown) {
      this.paymentState.set('error');
      const errorMsg = getApiErrorMessage(err, 'Error al registrar el pago digital.');
      this.paymentErrorMessage.set(errorMsg);
      this.message.error(errorMsg);
    } finally {
      endOp();
    }
  }

  async retrySale(): Promise<void> {
    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }
    await this.submitSale(true);
  }

  async retryPayment(): Promise<void> {
    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }
    const sale = this.createdSaleContext();
    if (!sale) return;
    if (this.selectedMethod() === 'CASH') {
      await this.executeCashPayment(sale.id, sale.saleNumber, sale.totalAmount, sale.currency, true);
    } else {
      await this.executeDigitalPayment(
        sale.id,
        sale.saleNumber,
        sale.totalAmount,
        sale.currency,
        this.selectedMethod(),
        true
      );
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
    source: EvidenceCaptureSource
  ): Promise<void> {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimeTypes.includes(file.type)) {
      this.evidenceErrorMessage.set('Formato no permitido. Solo se aceptan imágenes JPG, PNG o WebP.');
      this.evidenceState.set('error');
      this.message.error('Formato no permitido. Solo se aceptan imágenes JPG, PNG o WebP.');
      return;
    }

    const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB
    if (file.size <= 0 || file.size > MAX_SIZE_BYTES) {
      this.evidenceErrorMessage.set('El tamaño del archivo debe ser mayor a 0 y menor o igual a 10 MiB.');
      this.evidenceState.set('error');
      this.message.error('El archivo excede el tamaño máximo permitido de 10 MiB.');
      return;
    }

    const payment = this.recordedPayment();
    if (!payment) {
      this.evidenceErrorMessage.set('No se encontró el pago registrado.');
      this.evidenceState.set('error');
      return;
    }

    this.selectedEvidenceFile = file;
    this.selectedCaptureSource = source;

    // Immediate preview
    const objectUrl = URL.createObjectURL(file);
    this.previewUrl.set(objectUrl);

    // Durably preserve original evidence in the local queue
    const activeBizId = this.businessContext.activeBusinessId();
    if (this.captureQueueRepo && activeBizId) {
      try {
        await this.captureQueueRepo.save({
          id: payment.id,
          businessId: activeBizId,
          entryContext: {
            type: 'SALE',
            saleId: payment.saleId || '',
            saleNumber: payment.saleNumber,
            totalAmount: payment.amount,
            currency: payment.currency,
            paymentId: payment.id,
          },
          source,
          capturedAt: new Date().toISOString(),
          imageBlob: file,
          mimeType: file.type,
          sizeBytes: file.size,
          currency: payment.currency,
          method: payment.method,
          amount: payment.amount,
          ocrStatus: 'reading',
          stage: 'LOCAL_CAPTURED',
          idempotencyKeys: {
            paymentKey: payment.id,
            finalizeKey: this.finalizeIdempotency.getOrCreateKey(),
          },
          retryCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      } catch (storageErr) {
        console.warn('[NewSale] Failed to persist capture to queue:', storageErr);
      }
    }

    // Parallel Path B: Fast OCR extraction (does not wait for Path A!)
    void this.fastOcr.processReceipt(payment.id, file);

    if (!this.connectivity.isOnline()) {
      this.evidenceErrorMessage.set('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      this.evidenceState.set('error');
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }

    const endOp = this.transactionTracker.startOperation();
    this.evidenceErrorMessage.set(null);
    this.failedStage = null;

    try {
      // Step 1: Preparing (Client Web Crypto SHA-256)
      this.evidenceState.set('preparing');
      const arrayBuffer = await file.arrayBuffer();
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const sha256 = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
      this.computedSha256 = sha256;

      // Step 2: Uploading (Request Upload Intent + Direct PUT)
      this.evidenceState.set('uploading');
      const intent = await this.paymentsRepo.requestUploadIntent(
        payment.id,
        file.type,
        file.size,
        source
      );
      this.currentUploadIntent = intent;

      try {
        await this.paymentsRepo.uploadToPresignedUrl(
          intent.upload_url,
          file,
          file.type,
          intent.upload_fields,
          intent.required_headers
        );
      } catch (putErr) {
        this.failedStage = 'put';
        throw putErr;
      }

      // Step 3: Finalizing (Server-side metadata & hash verification)
      this.evidenceState.set('finalizing');
      const finalizeKey = this.finalizeIdempotency.refreshKey();
      const finalizePayload: EvidenceFinalizeRequest = {
        storage_key: intent.storage_key,
        sha256,
        mime_type: file.type,
        size_bytes: file.size,
        evidence_type: 'PAYMENT_RECEIPT',
        capture_source: source,
        captured_at: new Date().toISOString(),
      };
      this.lastFinalizeCommand = {
        paymentId: payment.id,
        idempotencyKey: finalizeKey,
        payload: finalizePayload,
      };

      try {
        const evidence = await this.paymentsRepo.finalizeEvidence(
          payment.id,
          finalizePayload,
          finalizeKey
        );

        this.uploadedEvidence.set(evidence);
        this.localOcrState.attachEvidence(payment.id, evidence.id);
        if (this.captureQueueRepo) {
          void this.captureQueueRepo.getById(payment.id).then((rec) => {
            if (rec) {
              void this.captureQueueRepo?.save({
                ...rec,
                evidenceId: evidence.id,
                stage: 'SYNCED',
                syncedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
            }
          });
        }
        this.evidenceState.set('uploaded');
        this.message.success('Comprobante recibido exitosamente (UPLOADED)');
      } catch (finErr) {
        this.failedStage = 'finalize';
        throw finErr;
      }
    } catch (err: unknown) {
      this.evidenceState.set('error');
      const errorMsg = getApiErrorMessage(
        err,
        this.failedStage === 'finalize'
          ? 'Error al finalizar el registro del comprobante.'
          : 'Error al subir el comprobante a almacenamiento.'
      );
      this.evidenceErrorMessage.set(errorMsg);
      this.message.error(errorMsg);
    } finally {
      endOp();
    }
  }

  async retryEvidence(): Promise<void> {
    if (!this.selectedEvidenceFile || !this.selectedCaptureSource) return;

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
      return;
    }

    if (this.failedStage === 'finalize' && this.lastFinalizeCommand) {
      // Reintentar finalize usando EXACTAMENTE el mismo body y la misma Idempotency-Key
      const stored = this.lastFinalizeCommand;
      const endOp = this.transactionTracker.startOperation();
      this.evidenceState.set('finalizing');
      this.evidenceErrorMessage.set(null);

      try {
        const evidence = await this.paymentsRepo.finalizeEvidence(
          stored.paymentId,
          stored.payload,
          stored.idempotencyKey
        );

        this.uploadedEvidence.set(evidence);
        this.localOcrState.attachEvidence(stored.paymentId, evidence.id);
        this.evidenceState.set('uploaded');
        this.message.success('Comprobante recibido exitosamente (UPLOADED)');
      } catch (err: unknown) {
        this.evidenceState.set('error');
        const errorMsg = getApiErrorMessage(err, 'Error al reintentar la finalización del comprobante.');
        this.evidenceErrorMessage.set(errorMsg);
        this.message.error(errorMsg);
      } finally {
        endOp();
      }
    } else {
      // Si falla subida, solicita nuevo upload intent y reintenta la subida
      await this.processEvidenceUpload(
        this.selectedEvidenceFile,
        this.selectedCaptureSource
      );
    }
  }

  finishAndNavigate(): void {
    this.router.navigate(['/sales']);
  }
}
