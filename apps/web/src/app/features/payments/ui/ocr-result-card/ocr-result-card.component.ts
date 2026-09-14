import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { PaymentsRepository } from '../../data-access/payments.repository';
import {
  EvidenceExtractionRead,
  EvidenceStatus,
  PaymentEvidenceRead,
} from '../../data-access/payments-http.models';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import {
  ConfidenceLevel,
  OCR_DISCLAIMER_COPY,
  OCR_LOAD_ERROR_COPY,
  OCR_OFFLINE_COPY,
  OCR_ORIGINAL_READ_COPY,
  OCR_TIMEOUT_COPY,
  formatConfidence,
  getConfidenceLevel,
  getEvidenceStatusLabel,
  getSafeExtractionErrorMessage,
} from '../../domain/ocr-presentation';
import { isReviewEligible } from '../../domain/evidence-review';
import { LocalOcrStatusComponent } from '../local-ocr-status/local-ocr-status.component';
import { LocalOcrStateService } from '../../data-access/local-ocr-state.service';
import { FastReceiptOcrService } from '../../data-access/fast-receipt-ocr.service';
import { FastOcrCardComponent } from '../fast-ocr-card/fast-ocr-card.component';

export type OcrCardState =
  | 'idle'
  | 'uploaded'
  | 'processing'
  | 'extracted'
  | 'failed'
  | 'timeout'
  | 'offline'
  | 'load-error'
  | 'no-evidence';

@Component({
  selector: 'app-ocr-result-card',
  standalone: true,
  imports: [NzIconDirective, LocalOcrStatusComponent, FastOcrCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ocr-result-card.component.html',
  styleUrl: './ocr-result-card.component.css',
})
export class OcrResultCardComponent implements OnInit {
  private readonly paymentsRepo = inject(PaymentsRepository);
  private readonly connectivity = inject(ConnectivityService);
  private readonly businessContext = inject(BusinessContextService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly localOcrState = inject(LocalOcrStateService);
  private readonly fastOcrService = inject(FastReceiptOcrService);

  @Input({ required: true }) paymentId!: string;
  @Input() initialEvidenceId?: string;
  @Input() autoStart: boolean = true;
  @Input() previewUrl?: string | null = null;

  readonly isOnline = this.connectivity.isOnline;

  readonly fastOcrSession = computed(() => this.fastOcrService.getSession(this.paymentId));
  readonly isFastOcrActive = computed(() => {
    const s = this.fastOcrSession();
    return s !== undefined && s.status !== 'idle';
  });

  readonly cardState = signal<OcrCardState>('idle');
  readonly evidence = signal<PaymentEvidenceRead | null>(null);
  readonly extraction = signal<EvidenceExtractionRead | null>(null);
  readonly safeErrorMessage = signal<string | null>(null);
  readonly isPollingActive = signal<boolean>(false);
  readonly localSession = computed(() => this.localOcrState.getForPayment(this.paymentId));
  readonly hasLocalSuggestion = computed(() => this.localSession()?.status === 'suggestion');

  private pollTimerId: ReturnType<typeof setTimeout> | null = null;
  private pollCount = 0;
  private isDestroyed = false;

  readonly MAX_POLL_ATTEMPTS = 25; // 25 attempts * 2s = ~50 seconds bounded limit
  readonly POLL_INTERVAL_MS = 2000;

  readonly disclaimerCopy = OCR_DISCLAIMER_COPY;
  readonly timeoutCopy = OCR_TIMEOUT_COPY;
  readonly offlineCopy = OCR_OFFLINE_COPY;
  readonly loadErrorCopy = OCR_LOAD_ERROR_COPY;
  readonly originalReadCopy = OCR_ORIGINAL_READ_COPY;

  readonly isReviewed = computed<boolean>(() => this.evidence()?.status === 'REVIEWED');

  readonly canReview = computed<boolean>(() =>
    this.businessContext.hasPermission('review_payment_evidence')
  );

  readonly isEligibleForManualReview = computed<boolean>(() => {
    const evi = this.evidence();
    const ext = this.extraction();
    if (!evi) return false;
    return isReviewEligible(evi.status, ext?.error_code);
  });

  readonly overallConfidenceLevel = computed<ConfidenceLevel | null>(() => {
    const ext = this.extraction();
    if (!ext || ext.overall_confidence == null) return null;
    return getConfidenceLevel(ext.overall_confidence);
  });

  readonly formattedOverallConfidence = computed<string | null>(() => {
    const ext = this.extraction();
    if (!ext || ext.overall_confidence == null) return null;
    return formatConfidence(ext.overall_confidence);
  });

  navigateToReview(): void {
    const evi = this.evidence();
    if (!evi) return;
    void this.router.navigate(['/payments', this.paymentId, 'evidence', evi.id, 'review']);
  }

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      this.stopPolling();
    });
  }

  ngOnInit(): void {
    if (this.autoStart) {
      this.startTracking();
    }
  }

  startTracking(): void {
    this.pollCount = 0;
    this.safeErrorMessage.set(null);

    if (this.isFastOcrActive()) {
      // Fast direct OCR is managing this payment directly.
      // Polling is completely skipped in normal online flow!
      return;
    }

    if (!this.connectivity.isOnline()) {
      this.cardState.set('offline');
      return;
    }

    this.runPollCycle();
  }

  retryOrRefresh(): void {
    if (!this.connectivity.isOnline()) {
      this.cardState.set('offline');
      return;
    }
    this.pollCount = 0;
    this.runPollCycle();
  }

  private stopPolling(): void {
    this.isPollingActive.set(false);
    if (this.pollTimerId !== null) {
      clearTimeout(this.pollTimerId);
      this.pollTimerId = null;
    }
  }

  private async runPollCycle(): Promise<void> {
    if (this.isDestroyed) return;

    if (!this.connectivity.isOnline()) {
      this.stopPolling();
      this.cardState.set('offline');
      return;
    }

    this.isPollingActive.set(true);

    try {
      const evidenceList = await this.paymentsRepo.listEvidence(this.paymentId);
      if (this.isDestroyed) return;

      if (!evidenceList || evidenceList.length === 0) {
        // No evidence found
        this.evidence.set(null);
        this.extraction.set(null);
        if (this.initialEvidenceId) {
          this.pollCount++;
          if (this.pollCount >= this.MAX_POLL_ATTEMPTS) {
            this.stopPolling();
            this.cardState.set('timeout');
          } else {
            this.scheduleNextPoll();
          }
        } else {
          this.stopPolling();
          this.cardState.set('no-evidence');
        }
        return;
      }

      let currentEvidence: PaymentEvidenceRead | undefined;
      if (this.initialEvidenceId) {
        currentEvidence = evidenceList.find((e) => e.id === this.initialEvidenceId);
        if (!currentEvidence) {
          // Invariant: authoritatively requested initialEvidenceId is not yet visible in list.
          // NEVER substitute silently with another evidence from the same payment.
          this.evidence.set(null);
          this.extraction.set(null);
          this.pollCount++;
          if (this.pollCount >= this.MAX_POLL_ATTEMPTS) {
            this.stopPolling();
            this.cardState.set('timeout');
          } else {
            this.scheduleNextPoll();
          }
          return;
        }
      } else {
        currentEvidence = evidenceList[evidenceList.length - 1];
      }

      this.evidence.set(currentEvidence);

      switch (currentEvidence.status) {
        case 'UPLOADED': {
          this.cardState.set('uploaded');
          this.pollCount++;
          if (this.pollCount >= this.MAX_POLL_ATTEMPTS) {
            this.stopPolling();
            this.cardState.set('timeout');
          } else {
            this.scheduleNextPoll();
          }
          break;
        }

        case 'PROCESSING': {
          this.cardState.set('processing');
          this.pollCount++;
          if (this.pollCount >= this.MAX_POLL_ATTEMPTS) {
            this.stopPolling();
            this.cardState.set('timeout');
          } else {
            this.scheduleNextPoll();
          }
          break;
        }

        case 'EXTRACTED':
        case 'REVIEWED': {
          this.stopPolling();
          const loaded = await this.loadExtraction(currentEvidence.id);
          if (this.isDestroyed) return;
          if (loaded && this.extraction()) {
            this.cardState.set('extracted');
          } else {
            this.cardState.set('load-error');
          }
          break;
        }

        case 'FAILED': {
          this.stopPolling();
          await this.loadExtraction(currentEvidence.id);
          if (this.isDestroyed) return;
          const ext = this.extraction();
          const safeMsg = getSafeExtractionErrorMessage(ext?.error_code);
          this.safeErrorMessage.set(safeMsg);
          this.cardState.set('failed');
          break;
        }

        default: {
          this.stopPolling();
          break;
        }
      }
    } catch {
      if (this.isDestroyed) return;
      this.pollCount++;
      if (this.pollCount >= this.MAX_POLL_ATTEMPTS) {
        this.stopPolling();
        this.cardState.set('timeout');
      } else {
        this.scheduleNextPoll();
      }
    }
  }

  private scheduleNextPoll(): void {
    if (this.isDestroyed) return;
    this.pollTimerId = setTimeout(() => {
      void this.runPollCycle();
    }, this.POLL_INTERVAL_MS);
  }

  private async loadExtraction(evidenceId: string): Promise<boolean> {
    try {
      const extractionResult = await this.paymentsRepo.getEvidenceExtraction(
        this.paymentId,
        evidenceId
      );
      if (!this.isDestroyed) {
        this.extraction.set(extractionResult);
        return true;
      }
      return false;
    } catch {
      if (!this.isDestroyed) {
        this.extraction.set(null);
      }
      return false;
    }
  }

  getStatusBadgeText(status: EvidenceStatus): string {
    return getEvidenceStatusLabel(status);
  }

  getConfidenceText(confidence: number): string {
    return formatConfidence(confidence);
  }

  formatFieldAmount(amountValue: string | undefined | null, currencyValue?: string | null): string {
    if (!amountValue) return 'No detectado';
    const curr = currencyValue || 'PEN';
    const symbol = curr === 'USD' ? '$' : 'S/';
    return `${symbol} ${amountValue}`;
  }

  formatFieldMethod(methodValue: string | undefined | null): string {
    if (!methodValue) return 'No detectado';
    const upper = methodValue.toUpperCase();
    if (upper === 'YAPE') return 'Yape';
    if (upper === 'PLIN') return 'Plin';
    if (upper === 'BANK_TRANSFER') return 'Transferencia';
    return methodValue;
  }

  formatFieldDate(dateValue: string | undefined | null): string {
    if (!dateValue) return 'No detectado';
    try {
      const d = new Date(dateValue);
      if (isNaN(d.getTime())) return dateValue;
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      const hours = String(d.getHours()).padStart(2, '0');
      const minutes = String(d.getMinutes()).padStart(2, '0');
      return `${day}/${month}/${year} ${hours}:${minutes}`;
    } catch {
      return dateValue;
    }
  }
}
