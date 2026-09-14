import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import {
  ArrowLeftOutline,
  BulbOutline,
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
import { LocalOcrStateService } from '../../data-access/local-ocr-state.service';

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
          BulbOutline,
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

  it('prefills a pending review from local advisory state and preserves a user edit when server OCR arrives', async () => {
    const uploadedEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'UPLOADED',
    };
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([uploadedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockRejectedValueOnce(new Error('pending'));

    const localState = TestBed.inject(LocalOcrStateService);
    const runId = localState.begin(mockPaymentId);
    localState.publish(
      mockPaymentId,
      runId,
      {
        payment_method: { value: 'YAPE', confidence: 97 },
        amount: { value: '9.92', confidence: 96 },
        currency: { value: 'PEN', confidence: 96 },
        operation_code: { value: '26101992', confidence: 94 },
        recipient: { value: 'Bodega Medina', confidence: 88 },
        occurred_at: { value: '2024-04-05T23:31:00-05:00', confidence: 92 },
        overallConfidence: 94,
        hasCriticalGaps: false,
      },
      {
        decodeMs: 2,
        preprocessMs: 4,
        workerInitMs: 100,
        ocrMs: 250,
        parseMs: 1,
        totalMs: 357,
        warmWorker: false,
      }
    );
    localState.attachEvidence(mockPaymentId, mockEvidenceId);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.formState().amount.currentValue).toBe('9.92');
    expect(component.formState().operation_code.currentValue).toBe('26101992');
    expect(component.hasAuthoritativeBaseline()).toBe(false);
    expect(component.isFormValid()).toBe(false);
    expect(fixture.nativeElement.querySelector('[data-testid="local-ocr-status"]')).not.toBeNull();

    component.onFieldValueChange('amount', '10.00');
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtraction);
    await component.loadAll();

    expect(component.formState().amount.initialValue).toBe('80.00');
    expect(component.formState().amount.currentValue).toBe('10.00');
    expect(component.formState().operation_code.currentValue).toBe('OP-123');
    expect(component.hasAuthoritativeBaseline()).toBe(true);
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

  it('retry reuses Idempotency-Key; changed payload generates a new key without boolean retry flag', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '40.00');
    component.reviewReason.set('Verificado');

    paymentsRepoMock.submitEvidenceReview.mockRejectedValueOnce(new Error('Network error'));

    // Attempt 1 fails (normal submit without flags)
    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
    const key1 = paymentsRepoMock.submitEvidenceReview.mock.calls[0][3];

    // Retry with same payload -> same key (normal submit without flags)
    paymentsRepoMock.submitEvidenceReview.mockRejectedValueOnce(new Error('Second error'));

    await component.submitReview();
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

    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(3);
    const key3 = paymentsRepoMock.submitEvidenceReview.mock.calls[2][3];
    expect(key3).not.toBe(key1);
  });

  it('UI PATH TEST: normal form submit -> network error -> normal form submit again uses SAME key; changed payload uses NEW key', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const form = el.querySelector('form.review-form') as HTMLFormElement;
    expect(form).toBeTruthy();

    // Fill form
    component.onFieldValueChange('amount', '50.00');
    component.reviewReason.set('Verificado en ventanilla');
    fixture.detectChanges();
    expect(component.isFormValid()).toBe(true);

    // 1. First normal form submit fails with network/timeout error
    paymentsRepoMock.submitEvidenceReview.mockRejectedValueOnce(new Error('Gateway Timeout 504'));

    form.dispatchEvent(new Event('submit'));
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
    const firstCallKey = paymentsRepoMock.submitEvidenceReview.mock.calls[0][3];
    expect(firstCallKey).toBeTruthy();
    expect(component.pageError()).toContain('Gateway Timeout 504');

    // 2. Second normal form submit (user clicks button / submits form again WITHOUT special retry flag)
    paymentsRepoMock.submitEvidenceReview.mockRejectedValueOnce(new Error('Connection reset'));

    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    saveBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(2);
    const secondCallKey = paymentsRepoMock.submitEvidenceReview.mock.calls[1][3];
    // Invariant: SAME Idempotency-Key
    expect(secondCallKey).toBe(firstCallKey);

    // 3. User changes payload (e.g. reason) after failure
    component.reviewReason.set('Verificado y corregido en ventanilla');
    fixture.detectChanges();

    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce({
      review_id: 'rev-002',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '50.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '50.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Verificado y corregido en ventanilla',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    });

    saveBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(3);
    const thirdCallKey = paymentsRepoMock.submitEvidenceReview.mock.calls[2][3];
    // Invariant: CHANGED payload generates NEW key
    expect(thirdCallKey).not.toBe(firstCallKey);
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

  it('effective currency null => UI shows No detectado, never PEN', async () => {
    const mockNullCurrencyExtraction: EvidenceExtractionRead = {
      ...mockExtraction,
      fields: {
        ...mockExtraction.fields,
        currency: null,
      },
    };

    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockNullCurrencyExtraction);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const eff = component.effectiveFields();
    expect(eff?.currency.value).toBeNull();

    const el = fixture.nativeElement as HTMLElement;
    const currencySummary = el.querySelector('[data-testid="eff-currency"]');
    expect(currencySummary).not.toBeNull();
    expect(currencySummary?.textContent).toContain('No detectado');
    expect(currencySummary?.textContent).not.toContain('PEN');

    // In form, initial and current values are null
    expect(component.formState().currency.initialValue).toBeNull();
    expect(component.formState().currency.currentValue).toBeNull();
    const currencySelect = el.querySelector('[data-testid="input-currency"]') as HTMLSelectElement;
    expect(currencySelect).not.toBeNull();
  });

  it('effective currency null unchanged => corrections omits currency', async () => {
    const mockNullCurrencyExtraction: EvidenceExtractionRead = {
      ...mockExtraction,
      fields: {
        ...mockExtraction.fields,
        currency: null,
      },
    };

    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockNullCurrencyExtraction);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Modify ONLY amount, leave currency null untouched
    component.onFieldValueChange('amount', '35.00');
    component.reviewReason.set('Verificación de monto');

    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce({
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '35.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '35.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
        currency: { value: null, source: 'OCR', ocr_confidence: null },
      },
      reason: 'Verificación de monto',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-10T16:00:00Z',
    });

    await component.submitReview();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalled();
    const payload = paymentsRepoMock.submitEvidenceReview.mock.calls[0][2];
    expect(payload.corrections.amount).toBe('35.00');
    expect(Object.keys(payload.corrections)).not.toContain('currency');
  });

  it('null -> PEN => corrections currency="PEN"', async () => {
    const mockNullCurrencyExtraction: EvidenceExtractionRead = {
      ...mockExtraction,
      fields: {
        ...mockExtraction.fields,
        currency: null,
      },
    };

    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockNullCurrencyExtraction);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // User modifies null -> PEN
    component.onFieldValueChange('currency', 'PEN');
    component.reviewReason.set('Moneda confirmada como PEN');

    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce({
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { currency: 'PEN' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        currency: { value: 'PEN', source: 'HUMAN_REVIEW', ocr_confidence: null },
      },
      reason: 'Moneda confirmada como PEN',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-10T16:00:00Z',
    });

    await component.submitReview();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalled();
    const payload = paymentsRepoMock.submitEvidenceReview.mock.calls[0][2];
    expect(payload.corrections.currency).toBe('PEN');
  });

  it('PEN explicit clear => corrections currency=null', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Default extraction has currency PEN; explicitly clear it
    component.onClearField('currency');
    component.reviewReason.set('Moneda eliminada por ilegible');

    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce({
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { currency: null },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        currency: { value: null, source: 'HUMAN_REVIEW', ocr_confidence: 88 },
      },
      reason: 'Moneda eliminada por ilegible',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-10T16:00:00Z',
    });

    await component.submitReview();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalled();
    const payload = paymentsRepoMock.submitEvidenceReview.mock.calls[0][2];
    expect(payload.corrections.currency).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(payload.corrections, 'currency')).toBe(true);
  });

  it('REVIEWED + reviews GET fails => OCR is NOT treated as latest effective state => submit blocked', async () => {
    const mockReviewedEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'REVIEWED',
    };

    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockReviewedEvidence]);
    paymentsRepoMock.listEvidenceReviews.mockRejectedValueOnce(new Error('500 Internal Server Error'));

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // 1. OCR is NOT treated as latest effective state
    expect(component.effectiveFields()).toBeNull();
    expect(component.hasAuthoritativeBaseline()).toBe(false);
    expect(component.isReviewHistoryLoaded()).toBe(false);

    const el = fixture.nativeElement as HTMLElement;
    // Effective summary does NOT show OCR data
    expect(el.querySelector('[data-testid="effective-fields-summary"]')).toBeNull();
    // Shows authority error with retry
    expect(el.querySelector('[data-testid="reviews-load-error-banner"]')).not.toBeNull();
    expect(el.textContent).toContain('No pudimos cargar los datos revisados.');

    // 2. Submit is blocked
    expect(component.isFormValid()).toBe(false);
    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Explicit submit invocation is also blocked
    component.reviewReason.set('Intento de guardar sin autoridad');
    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).not.toHaveBeenCalled();
  });

  it('EXTRACTED + extraction GET fails => submit blocked', async () => {
    paymentsRepoMock.getEvidenceExtraction.mockRejectedValueOnce(new Error('Network error'));

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Baseline is not complete
    expect(component.extractionLoaded()).toBe(false);
    expect(component.extractionLoadError()).not.toBeNull();
    expect(component.hasAuthoritativeBaseline()).toBe(false);
    expect(component.effectiveFields()).toBeNull();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="extraction-load-error-banner"]')).not.toBeNull();
    expect(component.isFormValid()).toBe(false);

    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    component.reviewReason.set('Intento de guardar');
    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).not.toHaveBeenCalled();
  });

  it('reviews GET success [] => valid empty history', async () => {
    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.reviewsLoaded()).toBe(true);
    expect(component.reviewsLoadError()).toBeNull();
    expect(component.isReviewHistoryLoaded()).toBe(true);
    expect(component.hasAuthoritativeBaseline()).toBe(true);
    expect(component.effectiveFields()).not.toBeNull();

    // Fill valid reason
    component.reviewReason.set('Revisión inicial con historial vacío');
    fixture.detectChanges();

    expect(component.isFormValid()).toBe(true);
    const el = fixture.nativeElement as HTMLElement;
    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
  });

  it('retry after load failure restores authoritative state', async () => {
    const mockReviewedEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'REVIEWED',
    };

    const mockSavedReview: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '75.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '75.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Ajuste previo',
      reviewed_by_user_id: 'user-001',
      created_at: '2026-09-09T20:05:00Z',
    };

    // First attempt: reviews GET fails
    paymentsRepoMock.listEvidence.mockResolvedValue([mockReviewedEvidence]);
    paymentsRepoMock.listEvidenceReviews.mockRejectedValueOnce(new Error('Connection failed'));

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.hasAuthoritativeBaseline()).toBe(false);
    expect(component.isFormValid()).toBe(false);

    // Second attempt: retry succeeds
    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([mockSavedReview]);

    await component.loadAll();
    fixture.detectChanges();

    expect(component.reviewsLoaded()).toBe(true);
    expect(component.reviewsLoadError()).toBeNull();
    expect(component.hasAuthoritativeBaseline()).toBe(true);
    expect(component.effectiveFields()?.amount.value).toBe('75.00');
    expect(component.effectiveFields()?.amount.source).toBe('HUMAN_REVIEW');

    component.reviewReason.set('Revisión posterior tras reintento');
    fixture.detectChanges();
    expect(component.isFormValid()).toBe(true);
  });

  it('copy regression test: does not contain any prohibited financial confirmation copy', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent || '';
    expect(containsProhibitedFinancialCopy(text)).toBe(false);
  });

  it('POST 201 + evidence refresh fail => no second POST and refresh retry is GET-only', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '50.00');
    component.reviewReason.set('Ajuste de monto');

    const newReview: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '50.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '50.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Ajuste de monto',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    };

    // Phase A: POST succeeds (201)
    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce(newReview);
    // Phase B: listEvidence fails
    paymentsRepoMock.listEvidence.mockRejectedValueOnce(new Error('Network error on evidence refresh'));
    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([newReview]);

    await component.submitReview();
    fixture.detectChanges();

    // 1. submitEvidenceReview called EXACTLY once
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);

    // 2. Mutation succeeded locally
    expect(component.reviewMutationSucceeded()).toBe(true);
    expect(component.refreshAfterMutationError()).not.toBeNull();

    // 3. UI says revisión guardada
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Revisión guardada');
    expect(component.isSuccessNoticeVisible()).toBe(true);

    // 4. UI says no pudimos actualizar datos
    expect(el.textContent).toContain('no pudimos actualizar los datos');

    // 5. Botón Guardar revisión disabled & isFormValid false
    expect(component.isFormValid()).toBe(false);
    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Calling submitReview again does NOT call backend POST
    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);

    // 6. Existe acción retry refresh
    const retryRefreshBtn = el.querySelector('[data-testid="btn-retry-refresh-after-mutation"]') as HTMLButtonElement;
    expect(retryRefreshBtn).not.toBeNull();
    expect(retryRefreshBtn.textContent).toContain('Volver a cargar datos');

    // 7. Retry refresh NO llama submitEvidenceReview, no new Idempotency-Key
    paymentsRepoMock.listEvidence.mockRejectedValueOnce(new Error('Still down'));
    retryRefreshBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.listEvidence).toHaveBeenCalledTimes(3); // 1 on init, 1 in submit, 1 in retry
  });

  it('POST 201 + reviews refresh fail => no second POST and submit remains disabled', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '60.00');
    component.reviewReason.set('Verificación de monto');

    const updatedEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'REVIEWED',
    };
    const newReview: EvidenceReviewRead = {
      review_id: 'rev-001',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '60.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '60.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Verificación de monto',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    };

    // Phase A: POST succeeds (201)
    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce(newReview);
    // Phase B: listEvidence succeeds, listEvidenceReviews fails
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([updatedEvidence]);
    paymentsRepoMock.listEvidenceReviews.mockRejectedValueOnce(new Error('500 reviews failed'));

    await component.submitReview();
    fixture.detectChanges();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
    expect(component.reviewMutationSucceeded()).toBe(true);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Revisión guardada');
    expect(el.textContent).toContain('no pudimos actualizar los datos');

    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Second submit attempt does not trigger POST
    await component.submitReview();
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
  });

  it('refresh recovery: POST 201 -> refresh fails -> Volver a cargar datos -> GETs succeed restores authoritative state', async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    component.onFieldValueChange('amount', '70.00');
    component.reviewReason.set('Monto corregido a 70.00');

    const updatedEvidence: PaymentEvidenceRead = {
      ...mockExtractedEvidence,
      status: 'REVIEWED',
    };
    const newReview: EvidenceReviewRead = {
      review_id: 'rev-002',
      evidence_id: mockEvidenceId,
      extraction_id: 'ext-001',
      revision: 1,
      corrections: { amount: '70.00' },
      effective_fields: {
        ...mockDefaultEffectiveFields,
        amount: { value: '70.00', source: 'HUMAN_REVIEW', ocr_confidence: 71 },
      },
      reason: 'Monto corregido a 70.00',
      reviewed_by_user_id: 'user-1',
      created_at: '2026-09-10T16:00:00Z',
    };

    // Phase A: POST 201
    paymentsRepoMock.submitEvidenceReview.mockResolvedValueOnce(newReview);
    // Phase B: refresh fails
    paymentsRepoMock.listEvidence.mockRejectedValueOnce(new Error('Temporary network drop'));

    await component.submitReview();
    fixture.detectChanges();

    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);
    expect(component.reviewMutationSucceeded()).toBe(true);
    expect(component.refreshAfterMutationError()).not.toBeNull();

    // User clicks "Volver a cargar datos" -> GETs succeed
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([updatedEvidence]);
    paymentsRepoMock.listEvidenceReviews.mockResolvedValueOnce([newReview]);

    const el = fixture.nativeElement as HTMLElement;
    const retryRefreshBtn = el.querySelector('[data-testid="btn-retry-refresh-after-mutation"]') as HTMLButtonElement;
    expect(retryRefreshBtn).not.toBeNull();

    retryRefreshBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Final state checks:
    // 1. submitEvidenceReview called EXACTLY once across entire flow
    expect(paymentsRepoMock.submitEvidenceReview).toHaveBeenCalledTimes(1);

    // 2. Evidence REVIEWED
    expect(component.evidence()?.status).toBe('REVIEWED');

    // 3. Latest review loaded
    expect(component.latestReview()).toEqual(newReview);

    // 4. effective_fields authoritative
    expect(component.effectiveFields()?.amount.value).toBe('70.00');
    expect(component.effectiveFields()?.amount.source).toBe('HUMAN_REVIEW');

    // 5. Form reset & reason empty
    expect(component.formState().amount.currentValue).toBe('70.00');
    expect(component.formState().amount.initialValue).toBe('70.00');
    expect(component.reviewReason()).toBe('');

    // 6. Mutation succeeded and refresh error are cleared
    expect(component.reviewMutationSucceeded()).toBe(false);
    expect(component.refreshAfterMutationError()).toBeNull();
    expect(el.querySelector('[data-testid="refresh-after-mutation-banner"]')).toBeNull();

    // 7. Submit is re-enabled for a future different review once user fills a new reason and adjustment
    component.onFieldValueChange('amount', '72.00');
    component.reviewReason.set('Segundo ajuste intencional');
    fixture.detectChanges();
    expect(component.isFormValid()).toBe(true);

    const saveBtn = el.querySelector('[data-testid="btn-save-review"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
  });
});
