import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import {
  ArrowLeftOutline,
  CheckCircleOutline,
  CheckOutline,
  ClockCircleOutline,
  CloseCircleOutline,
  CloseOutline,
  EditOutline,
  ExclamationCircleOutline,
  EyeOutline,
  FullscreenOutline,
  SyncOutline,
  WarningOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EvidenceReviewPageComponent } from './evidence-review-page.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import {
  EvidenceExtractionRead,
  EvidenceReviewRead,
  PaymentEvidenceRead,
} from '../../data-access/payments-http.models';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { TransactionTrackerService } from '../../../../core/transaction/transaction-tracker.service';
import { containsProhibitedFinancialCopy } from '../../domain/evidence-review';

describe('EvidenceReviewPageComponent', () => {
  let component: EvidenceReviewPageComponent;
  let fixture: ComponentFixture<EvidenceReviewPageComponent>;
  let router: Router;

  let isOnlineSignal: ReturnType<typeof signal<boolean>>;
  let activeBusinessIdSignal: ReturnType<typeof signal<string | null>>;

  let paymentsRepoMock: {
    listEvidence: ReturnType<typeof vi.fn>;
    getEvidenceExtraction: ReturnType<typeof vi.fn>;
    createEvidenceViewIntent: ReturnType<typeof vi.fn>;
    listEvidenceReviews: ReturnType<typeof vi.fn>;
    submitEvidenceReview: ReturnType<typeof vi.fn>;
  };

  let businessContextMock: {
    hasPermission: ReturnType<typeof vi.fn>;
    activeBusinessId: ReturnType<typeof signal<string | null>>;
  };

  const mockPaymentId = '018f01b5-d2f5-780a-80ba-45bb21b758d9';
  const mockEvidenceId = '018f01b5-fbbb-780a-80ba-45bb21b758d1';

  const mockExtractedEvidence: PaymentEvidenceRead = {
    id: mockEvidenceId,
    business_id: '018f01b5-5fc8-7d9d-a062-4e1ed10de327',
    payment_id: mockPaymentId,
    storage_key: `business/biz-1/payments/${mockPaymentId}/evidence/obj-1.jpg`,
    sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    mime_type: 'image/jpeg',
    size_bytes: 1048576,
    evidence_type: 'PAYMENT_RECEIPT',
    capture_source: 'CAMERA',
    status: 'EXTRACTED',
    captured_at: '2026-09-09T20:01:00Z',
    created_at: '2026-09-09T20:01:05Z',
  };

  const mockExtraction: EvidenceExtractionRead = {
    evidence_id: mockEvidenceId,
    status: 'EXTRACTED',
    engine: 'tesseract',
    engine_version: '5.3.0',
    fields: {
      payment_method: { value: 'YAPE', confidence: 94 },
      amount: { value: '80.00', confidence: 71 },
      currency: { value: 'PEN', confidence: 88 },
      operation_code: { value: 'OP-123', confidence: 62 },
      recipient: { value: 'TIENDA A', confidence: 81 },
      occurred_at: { value: '2026-09-09T20:00:00Z', confidence: 85 },
    },
    overall_confidence: 80,
    error_code: null,
    created_at: '2026-09-09T20:01:05Z',
    completed_at: '2026-09-09T20:01:10Z',
  };

  const mockDefaultEffectiveFields = {
    payment_method: { value: 'YAPE', source: 'OCR' as const, ocr_confidence: 94 },
    amount: { value: '80.00', source: 'OCR' as const, ocr_confidence: 71 },
    currency: { value: 'PEN', source: 'OCR' as const, ocr_confidence: 88 },
    operation_code: { value: 'OP-123', source: 'OCR' as const, ocr_confidence: 62 },
    recipient: { value: 'TIENDA A', source: 'OCR' as const, ocr_confidence: 81 },
    occurred_at: { value: '2026-09-09T20:00:00Z', source: 'OCR' as const, ocr_confidence: 85 },
  };

  const mockViewIntentResponse = {
    read_url: 'http://localhost:9000/payment-evidence/obj-1.jpg?signed=true',
    expires_at: '2026-09-10T16:05:00Z',
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    isOnlineSignal = signal<boolean>(true);
    activeBusinessIdSignal = signal<string | null>('018f01b5-5fc8-7d9d-a062-4e1ed10de327');

    paymentsRepoMock = {
      listEvidence: vi.fn().mockResolvedValue([mockExtractedEvidence]),
      getEvidenceExtraction: vi.fn().mockResolvedValue(mockExtraction),
      createEvidenceViewIntent: vi.fn().mockResolvedValue(mockViewIntentResponse),
      listEvidenceReviews: vi.fn().mockResolvedValue([]),
      submitEvidenceReview: vi.fn(),
    };

    businessContextMock = {
      hasPermission: vi.fn().mockReturnValue(true),
      activeBusinessId: activeBusinessIdSignal,
    };

    await TestBed.configureTestingModule({
      imports: [EvidenceReviewPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          CheckCircleOutline,
          CheckOutline,
          ClockCircleOutline,
          CloseCircleOutline,
          CloseOutline,
          EditOutline,
          ExclamationCircleOutline,
          EyeOutline,
          FullscreenOutline,
          SyncOutline,
          WarningOutline,
          WifiOutline,
        ]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => {
                  if (key === 'paymentId') return mockPaymentId;
                  if (key === 'evidenceId') return mockEvidenceId;
                  return null;
                },
              },
            },
          },
        },
        { provide: PaymentsRepository, useValue: paymentsRepoMock },
        { provide: BusinessContextService, useValue: businessContextMock },
        {
          provide: ConnectivityService,
          useValue: {
            isOnline: isOnlineSignal,
          },
        },
        TransactionTrackerService,
        {
          provide: NzMessageService,
          useValue: {
            success: vi.fn(),
            error: vi.fn(),
            warning: vi.fn(),
            info: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(EvidenceReviewPageComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should initialize and load evidence, extraction, and view intent on demand', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(paymentsRepoMock.listEvidence).toHaveBeenCalledWith(mockPaymentId);
    expect(paymentsRepoMock.getEvidenceExtraction).toHaveBeenCalledWith(mockPaymentId, mockEvidenceId);
    expect(paymentsRepoMock.createEvidenceViewIntent).toHaveBeenCalledWith(mockPaymentId, mockEvidenceId);

    expect(component.evidence()).toEqual(mockExtractedEvidence);
    expect(component.readUrl()).toBe(mockViewIntentResponse.read_url);
    expect(fixture.nativeElement.querySelector('[data-testid="evidence-image-frame"]')).not.toBeNull();
  });

  it('secure evidence image: read_url is kept strictly in memory and NOT persisted in localStorage/sessionStorage', async () => {
    const localSpy = vi.spyOn(Storage.prototype, 'setItem');
    const sessionSpy = vi.spyOn(sessionStorage, 'setItem');

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.readUrl()).toBe(mockViewIntentResponse.read_url);
    expect(localSpy).not.toHaveBeenCalled();
    expect(sessionSpy).not.toHaveBeenCalled();
  });

  it('secure evidence image: discarding URL on leaving screen / component destroy', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    expect(component.readUrl()).not.toBeNull();
    fixture.destroy();
    expect(component.readUrl()).toBeNull();
  });

  it('existing review uses latest effective_fields instead of original OCR', async () => {
    const mockExistingReview: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '75.00' },
      effective_fields: {
        payment_method: { value: 'YAPE', source: 'OCR', ocr_confidence: 94 },
        amount: { value: '75.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
        currency: { value: 'PEN', source: 'OCR', ocr_confidence: 88 },
        operation_code: { value: 'OP-123', source: 'OCR', ocr_confidence: 62 },
        recipient: { value: 'TIENDA A', source: 'OCR', ocr_confidence: 81 },
        occurred_at: { value: '2026-09-09T20:00:00Z', source: 'OCR', ocr_confidence: 85 },
      },
      reason: 'Monto corregido en revisión previa',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-09T20:05:00Z',
    };

    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([mockExistingReview]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const eff = component.effectiveFields();
    expect(eff?.amount.value).toBe('75.00');
    expect(eff?.amount.source).toBe('HUMAN_REVIEW');
    expect(component.formState().amount.currentValue).toBe('75.00');
  });

  it('OCR source displayed correctly and HUMAN_REVIEW source displayed correctly without inventing 100% confidence', async () => {
    const mockReview: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '50.00' },
      effective_fields: {
        payment_method: { value: 'YAPE', source: 'OCR', ocr_confidence: 94 },
        amount: { value: '50.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
        currency: { value: 'PEN', source: 'OCR', ocr_confidence: 88 },
        operation_code: { value: 'OP-123', source: 'OCR', ocr_confidence: 62 },
        recipient: { value: 'TIENDA A', source: 'OCR', ocr_confidence: 81 },
        occurred_at: { value: null, source: 'OCR', ocr_confidence: null },
      },
      reason: 'Verificado',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-09T20:05:00Z',
    };
    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([mockReview]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const amountField = el.querySelector('[data-testid="eff-amount"]');
    expect(amountField?.textContent).toContain('Revisado');
    expect(amountField?.textContent).not.toContain('100%');

    const methodField = el.querySelector('[data-testid="eff-payment-method"]');
    expect(methodField?.textContent).toContain('OCR');
    expect(methodField?.textContent).toContain('94%');
  });

  it('partial corrections: unchanged fields omitted, changed field included in corrections', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Modify ONLY amount from 80.00 to 30.00
    component.onFieldValueChange('amount', '30.00');
    component.reviewReason.set('Monto verificado en el comprobante');

    const mockSavedReview: EvidenceReviewRead = {
      review_id: 'rev-002',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '30.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '30.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Monto verificado en el comprobante',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-10T16:00:00Z',
    };
    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce(mockSavedReview);

    await component.submitReview();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalled();
    const lastCall = paymentsRepoMock.submitEvidenceReview.mock.calls[0];
    const payload = lastCall[2];

    // INVARIANT: recipient and others MUST NOT be in corrections!
    expect(payload.corrections).toEqual({ amount: '30.00' });
    expect(Object.keys(payload.corrections)).toEqual(['amount']);
  });

  it('explicit null: clicking "Quitar valor" sends explicit null in corrections', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Explicitly clear recipient
    component.onClearField('recipient');
    component.reviewReason.set('Destinatario ilegible en el comprobante');

    const mockSavedReview: EvidenceReviewRead = {
      review_id: 'rev-002',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { recipient: null },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        recipient: { value: null, source: 'HUMAN_REVIEW', ocr_confidence: 81 },
      },
      reason: 'Destinatario ilegible en el comprobante',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-10T16:00:00Z',
    };
    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce(mockSavedReview);

    await component.submitReview();

    const payload = paymentsRepoMock.submitEvidenceReview.mock.calls[0][2];
    expect(payload.corrections).toEqual({ recipient: null });
    expect(payload.corrections.recipient).toBeNull();
  });

  it('amount remains exact string and never parses via Number() or parseFloat()', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '150.20');
    component.reviewReason.set('Monto exacto verificado');

    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce({
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '150.20' },
      effective_fields: mockDefaultEffectiveFields,
      reason: 'Monto exacto verificado',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    });

    await component.submitReview();

    const payload = paymentsRepoMock.submitEvidenceReview.mock.calls[0][2];
    expect(typeof payload.corrections.amount).toBe('string');
    expect(payload.corrections.amount).toBe('150.20');
    expect(Number.isFinite(payload.corrections.amount)).toBe(false);
  });

  it('double submit produces one logical request and disables button while submitting', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '40.00');
    component.reviewReason.set('Verificado');

    // Simulate delayed response
    let resolveSubmit!: (val: EvidenceReviewRead) => void;
    const submitPromise = new Promise<EvidenceReviewRead>((resolve) => {
      resolveSubmit = resolve;
    });
    paymentsRepoMock.submitEvidenceReview.mockReturnValueOnce(submitPromise);

    // First call
    const firstCall = component.submitReview();
    expect(component.isSubmitting()).toBe(true);

    // Second call while pending (double tap)
    const secondCall = component.submitReview();

    resolveSubmit({
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '40.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '40.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Verificado',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    });

    await Promise.all([firstCall, secondCall]);

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
  });

  it('retry reuses Idempotency-Key; changed payload generates a new key', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '40.00');
    component.reviewReason.set('Verificado');

    paymentsRepoMock.submitEvidenceReview.mockRejectedValueOnce(new Error('Network error'));

    // Attempt 1 fails
    await component.submitReview(false);
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
    const key1 = paymentsRepoMock.submitEvidenceReview.mock.calls[0][3];

    // Retry with same payload -> same key
    paymentsRepoMock.submitEvidenceReview.mockRejectedValueOnce(new Error('Second error'));

    await component.submitReview(true);
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(2);
    const key2 = paymentsRepoMock.submitEvidenceReview.mock.calls[1][3];
    expect(key2).toBe(key1);

    // Now change payload and retry -> generates a new key
    component.onFieldValueChange('amount', '45.00');
    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce({
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '45.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '45.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Verificado',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    });

    await component.submitReview(true);
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(3);
    const key3 = paymentsRepoMock.submitEvidenceReview.mock.calls[2][3];
    expect(key3).not.toBe(key1);
  });

  it('review POST success refreshes backend state (evidence and reviews)', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '35.00');
    component.reviewReason.set('Ajuste de monto');

    const updatedEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'REVIEWED',
    };
    const newReview: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '35.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '35.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Ajuste de monto',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    };

    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce(newReview);
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([updatedEvidence]);
    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([newReview]);

    await component.submitReview();

    expect(paymentsRepoMock.listEvidence).toHaveBeenCalledTimes(2);
    expect(paymentsRepoMock.listEvidenceReviews).toHaveBeenCalledTimes(2);
    expect(component.evidence()?.status).toBe('REVIEWED');
    expect(component.reviews().length).toBe(1);
    expect(component.isSuccessNoticeVisible()).toBe(true);
  });

  it('revision history displays in ascending order', async () => {
    const review1: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '30.00' },
      effective_fields: mockDefaultEffectiveFields,
      reason: 'Primera corrección',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    };
    const review2: EvidenceReviewRead = {
      review_id: 'rev-002',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 2,
      corrections: { recipient: 'Tienda Central' },
      effective_fields: mockDefaultEffectiveFields,
      reason: 'Segunda corrección',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:05:00Z',
    };

    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([review1, review2]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const historyItems = el.querySelectorAll('[data-testid="history-item"]');
    expect(historyItems.length).toBe(2);
    expect(historyItems[0].textContent).toContain('Revisión #1');
    expect(historyItems[1].textContent).toContain('Revisión #2');
  });

  it('offline blocks save and preserves current form in memory', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // User types in form
    component.onFieldValueChange('amount', '99.00');
    component.reviewReason.set('Cambio de valor');

    // Network goes offline
    isOnlineSignal.set(false);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="offline-banner"]')).not.toBeNull();
    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Call submitReview manually
    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).not.toHaveBeenCalled();

    // Verify form remains intact in memory
    expect(component.formState().amount.currentValue).toBe('99.00');
    expect(component.reviewReason()).toBe('Cambio de valor');
  });

  it('business switch clears review state and navigates back to payments', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.readUrl()).not.toBeNull();

    // Active business switches
    activeBusinessIdSignal.set('018f01b5-9999-7d9d-a062-4e1ed10de999');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    // read_url discarded and navigated out
    expect(component.readUrl()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/payments']);
  });

  it('integrity failure is not offered for manual acceptance', async () => {
    const mockIntegrityEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'FAILED',
    };
    const mockIntegrityExtraction: EvidenceExtractionRead = {
      ...mockExtraction,
      status: 'FAILED',
      error_code: 'STORAGE_HASH_MISMATCH',
    };

    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockIntegrityEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockIntegrityExtraction);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="btn-save-review"]')).toBeNull();
    expect(el.textContent).toContain('No pudimos validar el archivo del comprobante.');
  });

  it('copy regression test: does not contain any prohibited financial confirmation copy', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent || '';
    expect(containsProhibitedFinancialCopy(text)).toBe(false);
  });
});
