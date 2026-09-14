import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { PaymentsRepository } from '../../data-access/payments.repository';
import {
  EffectiveEvidenceFieldsRead,
  EvidenceExtractionRead,
  EvidenceReviewCreateRequest,
  EvidenceReviewRead,
  PaymentEvidenceRead,
} from '../../data-access/payments-http.models';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { TransactionTrackerService } from '../../../../core/transaction/transaction-tracker.service';
import { IdempotencyTracker } from '../../../../core/idempotency/idempotency';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import {
  FIELD_LABELS,
  FormFieldState,
  REVIEW_COPIES,
  REVIEWABLE_FIELD_KEYS,
  ReviewableFieldKey,
  buildPartialCorrections,
  getFieldSourceLabel,
  isIntegrityFailure,
  isReviewEligible,
  validateExactAmount,
  validateReviewReason,
} from '../../domain/evidence-review';
import { getSafeExtractionErrorMessage } from '../../domain/ocr-presentation';
import { localSuggestionValues } from '../../domain/local-ocr';
import { LocalOcrStateService } from '../../data-access/local-ocr-state.service';
import { LocalOcrStatusComponent } from '../../ui/local-ocr-status/local-ocr-status.component';

@Component({
  selector: 'app-evidence-review-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective, LocalOcrStatusComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './evidence-review-page.component.html',
  styleUrl: './evidence-review-page.component.css',
})
export class EvidenceReviewPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly businessContext = inject(BusinessContextService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly transactionTracker = inject(TransactionTrackerService);
  private readonly message = inject(NzMessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly localOcrState = inject(LocalOcrStateService);

  readonly copies = REVIEW_COPIES;
  readonly fieldLabels = FIELD_LABELS;
  readonly fieldKeys = REVIEWABLE_FIELD_KEYS;

  // Identifiers
  readonly paymentId = signal<string>('');
  readonly evidenceId = signal<string>('');
  private initialBusinessId: string | null = null;
  private readonly touchedFields = new Set<ReviewableFieldKey>();
  private localSuggestionApplied = false;

  // State signals
  readonly isLoading = signal<boolean>(true);
  readonly isSubmitting = signal<boolean>(false);
  readonly evidence = signal<PaymentEvidenceRead | null>(null);
  readonly extraction = signal<EvidenceExtractionRead | null>(null);
  readonly extractionLoaded = signal<boolean>(false);
  readonly extractionLoadError = signal<string | null>(null);
  readonly reviews = signal<readonly EvidenceReviewRead[]>([]);
  readonly reviewsLoaded = signal<boolean>(false);
  readonly reviewsLoadError = signal<string | null>(null);
  readonly pageError = signal<string | null>(null);
  readonly isSuccessNoticeVisible = signal<boolean>(false);
  readonly reviewMutationSucceeded = signal<boolean>(false);
  readonly refreshAfterMutationError = signal<string | null>(null);
  readonly isRefreshingAfterMutation = signal<boolean>(false);

  // Secure Image View Intent (strictly in memory, never persisted)
  readonly readUrl = signal<string | null>(null);
  readonly expiresAt = signal<string | null>(null);
  readonly isImageLoading = signal<boolean>(false);
  readonly isImageExpired = signal<boolean>(false);
  readonly isZoomModalOpen = signal<boolean>(false);

  // Connectivity
  readonly isOnline = this.connectivity.isOnline;

  readonly localSession = computed(() =>
    this.localOcrState.getForEvidence(this.paymentId(), this.evidenceId())
  );

  readonly localSuggestion = computed(() => this.localSession()?.suggestion ?? null);

  readonly isServerVerificationPending = computed(() => {
    const status = this.evidence()?.status;
    return status === 'UPLOADED' || status === 'PROCESSING';
  });

  // Permission
  readonly canReview = computed<boolean>(() =>
    this.businessContext.hasPermission('review_payment_evidence')
  );

  // Computed Latest Review
  readonly latestReview = computed<EvidenceReviewRead | null>(() => {
    const list = this.reviews();
    return list.length > 0 ? list[list.length - 1] : null;
  });

  // Review History State
  readonly isReviewHistoryLoaded = computed<boolean>(() => {
    return this.reviewsLoaded() && !this.reviewsLoadError();
  });

  // Authoritative Effective Fields
  readonly effectiveFields = computed<EffectiveEvidenceFieldsRead | null>(() => {
    const evi = this.evidence();
    if (!evi) return null;

    if (evi.status === 'REVIEWED') {
      // Invariant: For REVIEWED evidence, latest review effective_fields is authoritative.
      // NEVER fall back silently to OCR if reviews failed to load or history is missing!
      if (this.reviewsLoadError() || !this.reviewsLoaded()) {
        return null;
      }
      const review = this.latestReview();
      if (review) {
        return review.effective_fields;
      }
      return null;
    }

    // If review history exists, latest review is authoritative
    const review = this.latestReview();
    if (review) {
      return review.effective_fields;
    }

    // For unreviewed evidence (EXTRACTED, FAILED), extraction baseline is required.
    // If extraction failed to load, do NOT treat baseline as complete.
    if (this.extractionLoadError() || !this.extractionLoaded()) {
      return null;
    }

    const ext = this.extraction();
    if (ext) {
      return {
        payment_method: {
          value: ext.fields.payment_method?.value ?? null,
          source: 'OCR',
          ocr_confidence: ext.fields.payment_method?.confidence ?? null,
        },
        amount: {
          value: ext.fields.amount?.value ?? null,
          source: 'OCR',
          ocr_confidence: ext.fields.amount?.confidence ?? null,
        },
        currency: {
          value: ext.fields.currency?.value ?? null,
          source: 'OCR',
          ocr_confidence: ext.fields.currency?.confidence ?? null,
        },
        operation_code: {
          value: ext.fields.operation_code?.value ?? null,
          source: 'OCR',
          ocr_confidence: ext.fields.operation_code?.confidence ?? null,
        },
        recipient: {
          value: ext.fields.recipient?.value ?? null,
          source: 'OCR',
          ocr_confidence: ext.fields.recipient?.confidence ?? null,
        },
        occurred_at: {
          value: ext.fields.occurred_at?.value ?? null,
          source: 'OCR',
          ocr_confidence: ext.fields.occurred_at?.confidence ?? null,
        },
      };
    }
    return null;
  });

  // Authoritative baseline loaded
  readonly hasAuthoritativeBaseline = computed<boolean>(() => {
    const evi = this.evidence();
    if (!evi) return false;

    if (evi.status === 'REVIEWED') {
      return (
        this.isReviewHistoryLoaded() &&
        this.latestReview() !== null &&
        this.effectiveFields() !== null
      );
    }

    if (this.latestReview() !== null) {
      return this.isReviewHistoryLoaded() && this.effectiveFields() !== null;
    }

    if (evi.status === 'EXTRACTED' || evi.status === 'FAILED') {
      return (
        this.extractionLoaded() &&
        !this.extractionLoadError() &&
        this.isReviewHistoryLoaded() &&
        this.effectiveFields() !== null
      );
    }

    return false;
  });

  // Eligibility
  readonly isEligible = computed<boolean>(() => {
    const evi = this.evidence();
    const ext = this.extraction();
    if (!evi) return false;
    return isReviewEligible(evi.status, ext?.error_code);
  });

  readonly isIntegrityBlocked = computed<boolean>(() => {
    const ext = this.extraction();
    return isIntegrityFailure(ext?.error_code);
  });

  // In-Memory Form State
  readonly formState = signal<Record<ReviewableFieldKey, FormFieldState>>({
    payment_method: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
    amount: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
    currency: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
    operation_code: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
    recipient: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
    occurred_at: { initialValue: null, currentValue: null, isExplicitlyCleared: false },
  });

  // Reason
  readonly reviewReason = signal<string>('');
  readonly reasonValidation = computed(() => validateReviewReason(this.reviewReason()));

  // Form Validation
  readonly isAmountValid = computed<boolean>(() => {
    const amtState = this.formState().amount;
    if (amtState.isExplicitlyCleared) return true;
    const val = amtState.currentValue?.trim();
    if (!val) {
      // If cleared or null
      return amtState.initialValue === null;
    }
    return validateExactAmount(val);
  });

  readonly isFormValid = computed<boolean>(() => {
    if (this.reviewMutationSucceeded()) return false;
    if (!this.canReview()) return false;
    if (!this.isEligible()) return false;
    if (!this.hasAuthoritativeBaseline()) return false;
    if (!this.isReviewHistoryLoaded()) return false;
    if (!this.reasonValidation().valid) return false;
    if (!this.isAmountValid()) return false;
    return true;
  });


  // Idempotency tracking
  private readonly idempotencyTracker = new IdempotencyTracker();

  constructor() {
    // Discard all secure URLs and session state upon component destruction
    this.destroyRef.onDestroy(() => {
      this.readUrl.set(null);
      this.expiresAt.set(null);
      this.idempotencyTracker.reset();
    });

    // Tenant Isolation: Watch active business changes
    effect(() => {
      const activeId = this.businessContext.activeBusinessId();
      if (this.initialBusinessId && activeId && activeId !== this.initialBusinessId) {
        this.onBusinessChanged();
      }
    });

    effect(() => {
      const suggestion = this.localSuggestion();
      if (suggestion && !this.hasAuthoritativeBaseline() && !this.localSuggestionApplied) {
        this.applyLocalSuggestion(suggestion);
      }
    });
  }

  ngOnInit(): void {
    const pId = this.route.snapshot.paramMap.get('paymentId') || '';
    const eId = this.route.snapshot.paramMap.get('evidenceId') || '';
    this.paymentId.set(pId);
    this.evidenceId.set(eId);
    this.initialBusinessId = this.businessContext.activeBusinessId();

    if (!pId || !eId) {
      this.pageError.set('Identificadores de pago o comprobante no especificados.');
      this.isLoading.set(false);
      return;
    }

    void this.loadAll();
  }

  private onBusinessChanged(): void {
    // Invalidate and discard immediately
    this.readUrl.set(null);
    this.expiresAt.set(null);
    this.idempotencyTracker.reset();
    this.message.warning('El contexto del negocio cambió. Redirigiendo...');
    void this.router.navigate(['/payments']);
  }

  async loadAll(): Promise<void> {
    this.isLoading.set(true);
    this.pageError.set(null);
    this.extractionLoaded.set(false);
    this.extractionLoadError.set(null);
    this.reviewsLoaded.set(false);
    this.reviewsLoadError.set(null);
    this.reviewMutationSucceeded.set(false);
    this.refreshAfterMutationError.set(null);

    try {
      const pId = this.paymentId();
      const eId = this.evidenceId();

      // 1. Evidence record
      const evidenceList = await this.paymentsRepo.listEvidence(pId);
      const foundEvidence = evidenceList.find((e) => e.id === eId);
      if (!foundEvidence) {
        this.pageError.set('No se encontró el comprobante solicitado en este negocio.');
        this.isLoading.set(false);
        return;
      }
      this.evidence.set(foundEvidence);

      // 2. Extraction record (if exists or expected)
      try {
        const ext = await this.paymentsRepo.getEvidenceExtraction(pId, eId);
        this.extraction.set(ext);
        this.extractionLoaded.set(true);
        this.extractionLoadError.set(null);
      } catch (err: unknown) {
        this.extraction.set(null);
        this.extractionLoaded.set(false);
        if (
          foundEvidence.status === 'EXTRACTED' ||
          foundEvidence.status === 'REVIEWED' ||
          foundEvidence.status === 'FAILED'
        ) {
          this.extractionLoadError.set(
            getApiErrorMessage(err, REVIEW_COPIES.EXTRACTION_LOAD_ERROR)
          );
        }
      }

      // 3. Reviews list
      try {
        const revList = await this.paymentsRepo.listEvidenceReviews(pId, eId);
        this.reviews.set(revList);
        this.reviewsLoaded.set(true);
        this.reviewsLoadError.set(null);
      } catch (err: unknown) {
        this.reviews.set([]);
        this.reviewsLoaded.set(false);
        this.reviewsLoadError.set(
          foundEvidence.status === 'REVIEWED'
            ? REVIEW_COPIES.REVIEWS_LOAD_ERROR
            : getApiErrorMessage(err, 'No pudimos cargar el historial de revisiones.')
        );
      }

      // Check integrity failure
      if (this.isIntegrityBlocked()) {
        const safeError = getSafeExtractionErrorMessage(this.extraction()?.error_code);
        this.pageError.set(safeError);
        this.isLoading.set(false);
        return;
      }

      // 4. Initialize form state from effective fields if available
      this.resetFormFromEffective();

      // 5. Load secure view intent
      await this.loadViewIntent();
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Error al cargar los datos del comprobante.');
      this.pageError.set(msg);
    } finally {
      this.isLoading.set(false);
    }
  }

  async loadViewIntent(): Promise<void> {
    if (!this.connectivity.isOnline()) {
      this.isImageLoading.set(false);
      return;
    }

    this.isImageLoading.set(true);
    this.isImageExpired.set(false);

    try {
      const res = await this.paymentsRepo.createEvidenceViewIntent(
        this.paymentId(),
        this.evidenceId()
      );
      this.readUrl.set(res.read_url);
      this.expiresAt.set(res.expires_at);
    } catch {
      this.readUrl.set(null);
      this.isImageExpired.set(true);
    } finally {
      this.isImageLoading.set(false);
    }
  }

  onImageError(): void {
    // If the image fails to load (e.g. presigned URL expired after 5 minutes)
    this.isImageExpired.set(true);
    this.readUrl.set(null);
  }

  toggleZoomModal(): void {
    this.isZoomModalOpen.update((v) => !v);
  }

  resetFormFromEffective(): void {
    const effective = this.effectiveFields();
    if (!effective) return;

    const previous = this.formState();
    this.formState.set({
      payment_method: {
        initialValue: effective.payment_method.value,
        currentValue: this.touchedFields.has('payment_method')
          ? previous.payment_method.currentValue
          : effective.payment_method.value,
        isExplicitlyCleared: this.touchedFields.has('payment_method')
          ? previous.payment_method.isExplicitlyCleared
          : false,
      },
      amount: {
        initialValue: effective.amount.value,
        currentValue: this.touchedFields.has('amount')
          ? previous.amount.currentValue
          : effective.amount.value,
        isExplicitlyCleared: this.touchedFields.has('amount')
          ? previous.amount.isExplicitlyCleared
          : false,
      },
      currency: {
        initialValue: effective.currency.value ?? null,
        currentValue: this.touchedFields.has('currency')
          ? previous.currency.currentValue
          : effective.currency.value ?? null,
        isExplicitlyCleared: this.touchedFields.has('currency')
          ? previous.currency.isExplicitlyCleared
          : false,
      },
      operation_code: {
        initialValue: effective.operation_code.value,
        currentValue: this.touchedFields.has('operation_code')
          ? previous.operation_code.currentValue
          : effective.operation_code.value,
        isExplicitlyCleared: this.touchedFields.has('operation_code')
          ? previous.operation_code.isExplicitlyCleared
          : false,
      },
      recipient: {
        initialValue: effective.recipient.value,
        currentValue: this.touchedFields.has('recipient')
          ? previous.recipient.currentValue
          : effective.recipient.value,
        isExplicitlyCleared: this.touchedFields.has('recipient')
          ? previous.recipient.isExplicitlyCleared
          : false,
      },
      occurred_at: {
        initialValue: effective.occurred_at.value,
        currentValue: this.touchedFields.has('occurred_at')
          ? previous.occurred_at.currentValue
          : effective.occurred_at.value,
        isExplicitlyCleared: this.touchedFields.has('occurred_at')
          ? previous.occurred_at.isExplicitlyCleared
          : false,
      },
    });
    this.localSuggestionApplied = false;
  }

  private applyLocalSuggestion(suggestion: NonNullable<ReturnType<typeof this.localSuggestion>>): void {
    const values = localSuggestionValues(suggestion);
    this.formState.update((previous) => {
      const next = { ...previous };
      for (const key of REVIEWABLE_FIELD_KEYS) {
        if (this.touchedFields.has(key) || values[key] === null) continue;
        next[key] = {
          ...previous[key],
          currentValue: values[key],
          isExplicitlyCleared: false,
        };
      }
      return next;
    });
    this.localSuggestionApplied = true;
  }

  onFieldValueChange(key: ReviewableFieldKey, val: string | null): void {
    this.touchedFields.add(key);
    this.formState.update((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        currentValue: val,
        isExplicitlyCleared: false,
      },
    }));
  }

  onClearField(key: ReviewableFieldKey): void {
    this.touchedFields.add(key);
    this.formState.update((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        currentValue: null,
        isExplicitlyCleared: true,
      },
    }));
  }

  onRestoreField(key: ReviewableFieldKey): void {
    this.touchedFields.add(key);
    this.formState.update((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        currentValue: prev[key].initialValue,
        isExplicitlyCleared: false,
      },
    }));
  }

  getSourceLabel(fieldKey: ReviewableFieldKey): string {
    const field = this.effectiveFields()?.[fieldKey];
    if (!field) return 'OCR';
    return getFieldSourceLabel(field.source);
  }

  getConfidenceDisplay(fieldKey: ReviewableFieldKey): string | null {
    const field = this.effectiveFields()?.[fieldKey];
    if (!field || field.ocr_confidence == null) return null;
    return `${field.ocr_confidence}%`;
  }

  async submitReview(): Promise<void> {
    if (!this.connectivity.isOnline()) {
      this.message.warning(REVIEW_COPIES.OFFLINE_BLOCK_COPY);
      return;
    }

    if (!this.canReview()) {
      this.message.error('No tienes permiso para revisar comprobantes de pago.');
      return;
    }

    if (!this.hasAuthoritativeBaseline() || !this.isReviewHistoryLoaded()) {
      this.message.error(REVIEW_COPIES.AUTHORITATIVE_LOAD_ERROR);
      return;
    }

    // Invariant: Once mutation has succeeded, submit remains read-only / disabled
    // until authoritative refresh completes.
    if (this.reviewMutationSucceeded() || !this.isFormValid() || this.isSubmitting()) {
      return;
    }

    const endOp = this.transactionTracker.startOperation();
    this.isSubmitting.set(true);
    this.pageError.set(null);
    this.refreshAfterMutationError.set(null);
    this.isSuccessNoticeVisible.set(false);

    const corrections = buildPartialCorrections(this.formState());
    const reason = this.reviewReason().trim();

    const requestPayload: EvidenceReviewCreateRequest = {
      corrections,
      reason,
    };

    const payloadFingerprint = JSON.stringify(requestPayload);

    // Idempotency: automatic payload-aware key tracking (ADR-005)
    // Same logical payload + unconfirmed mutation => reuses Idempotency-Key
    // Changed payload or new mutation => generates fresh Idempotency-Key
    const idempotencyKey = this.idempotencyTracker.getKeyForPayload(payloadFingerprint);

    // ============================================================
    // PHASE A: Mutation (POST review)
    // ============================================================
    try {
      await this.paymentsRepo.submitEvidenceReview(
        this.paymentId(),
        this.evidenceId(),
        requestPayload,
        idempotencyKey
      );

      // Mutation completed on server. Record local success immediately.
      this.reviewMutationSucceeded.set(true);
      this.idempotencyTracker.reset();

      this.message.success(REVIEW_COPIES.REVIEW_SAVED);
      this.isSuccessNoticeVisible.set(true);
    } catch (err: unknown) {
      // PHASE A failure: Mutation outcome failed or unknown.
      // Command identity is NOT reset so retry with same payload can reuse key.
      const errorMsg = getApiErrorMessage(err, 'Error al guardar la revisión.');
      this.pageError.set(errorMsg);
      this.message.error(errorMsg);
      this.isSubmitting.set(false);
      endOp();
      return;
    }

    // ============================================================
    // PHASE B: Authoritative Refresh (GET evidence + GET reviews)
    // ============================================================
    try {
      await this.performAuthoritativeRefresh();
    } finally {
      this.isSubmitting.set(false);
      endOp();
    }
  }

  /**
   * Refreshes authoritative state from backend after mutation or upon user recovery action.
   * NEVER sends a POST request.
   */
  async performAuthoritativeRefresh(): Promise<void> {
    const pId = this.paymentId();
    const eId = this.evidenceId();
    if (!pId || !eId) return;

    try {
      const [updatedEvidenceList, updatedReviews] = await Promise.all([
        this.paymentsRepo.listEvidence(pId),
        this.paymentsRepo.listEvidenceReviews(pId, eId),
      ]);

      const foundEvi = updatedEvidenceList.find((e) => e.id === eId);
      if (foundEvi) {
        this.evidence.set(foundEvi);
      }
      this.reviews.set(updatedReviews);
      this.reviewsLoaded.set(true);
      this.reviewsLoadError.set(null);

      // Reset form to the new effective fields
      this.touchedFields.clear();
      this.resetFormFromEffective();
      this.reviewReason.set('');
      this.reviewMutationSucceeded.set(false);
      this.refreshAfterMutationError.set(null);
    } catch (err: unknown) {
      const errorDetail = getApiErrorMessage(err, REVIEW_COPIES.REFRESH_FAILED_AFTER_SAVE);
      this.refreshAfterMutationError.set(errorDetail);
      this.message.warning(REVIEW_COPIES.REFRESH_FAILED_AFTER_SAVE);
    }
  }

  /**
   * Recovery action when mutation succeeded but background refresh failed.
   * Invoked via "Volver a cargar datos". Only runs GET requests.
   */
  async retryAuthoritativeRefresh(): Promise<void> {
    if (this.isRefreshingAfterMutation() || this.isSubmitting()) {
      return;
    }
    this.isRefreshingAfterMutation.set(true);
    try {
      await this.performAuthoritativeRefresh();
    } finally {
      this.isRefreshingAfterMutation.set(false);
    }
  }


  navigateBack(): void {
    const pId = this.paymentId();
    if (pId) {
      void this.router.navigate(['/payments', pId]);
    } else {
      void this.router.navigate(['/payments']);
    }
  }
}
