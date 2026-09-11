import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  SyncOutline,
  InfoCircleOutline,
  WarningOutline,
  FileTextOutline,
  AuditOutline,
  CreditCardOutline,
  PlusOutline,
  WalletOutline,
  DollarOutline,
  MobileOutline,
  BankOutline,
  FileSearchOutline,
  CameraOutline,
  UploadOutline,
  CheckCircleOutline,
  CloseCircleOutline,
} from '@ant-design/icons-angular/icons';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { PaymentDetailPageComponent } from './payment-detail-page.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import {
  PaymentDuplicateCandidateRead,
  PaymentEvidenceRead,
  PaymentRead,
} from '../../data-access/payments-http.models';

describe('PaymentDetailPageComponent', () => {
  let component: PaymentDetailPageComponent;
  let fixture: ComponentFixture<PaymentDetailPageComponent>;
  let paymentsRepoMock: {
    getPaymentById: ReturnType<typeof vi.fn>;
    listDuplicateCandidates: ReturnType<typeof vi.fn>;
    listEvidence: ReturnType<typeof vi.fn>;
    requestUploadIntent: ReturnType<typeof vi.fn>;
    uploadToPresignedUrl: ReturnType<typeof vi.fn>;
    finalizeEvidence: ReturnType<typeof vi.fn>;
  };
  let businessContextMock: {
    hasPermission: ReturnType<typeof vi.fn>;
  };

  const mockPayment: PaymentRead = {
    id: 'pay-uuid-777',
    business_id: 'biz-1',
    shift_id: 'shift-uuid-888',
    created_by_user_id: 'user-uuid-999',
    method: 'YAPE',
    amount: '35.00',
    currency: 'PEN',
    verification_status: 'RECORDED',
    occurred_at: '2026-09-09T14:30:00Z',
    created_at: '2026-09-09T14:30:00Z',
    duplicate_status: 'POSSIBLE_DUPLICATE',
    allocation: {
      payment_id: 'pay-uuid-777',
      sale_id: 'sale-uuid-111',
      allocated_amount: '35.00',
      currency: 'PEN',
    },
  };

  const mockCandidate: PaymentDuplicateCandidateRead = {
    candidate_id: 'cand-1',
    related_payment_id: 'pay-uuid-prev',
    signals: [
      'IDENTICAL_EVIDENCE_SHA',
      'SAME_OPERATION_CODE',
      'SAME_AMOUNT',
      'SAME_METHOD',
      'SAME_CURRENCY',
      'NEAR_OCCURRED_AT',
      'SAME_RECIPIENT',
    ],
    detected_at: '2026-09-09T14:31:00Z',
    status: 'ACTIVE',
  };

  const mockEvidence: PaymentEvidenceRead = {
    id: 'evi-1',
    business_id: 'biz-1',
    payment_id: 'pay-uuid-777',
    storage_key: 'uploads/evi-1.jpg',
    sha256: 'abc123sha',
    mime_type: 'image/jpeg',
    size_bytes: 2048,
    evidence_type: 'PAYMENT_RECEIPT',
    capture_source: 'FILE',
    status: 'EXTRACTED',
    captured_at: '2026-09-09T14:30:00Z',
    created_at: '2026-09-09T14:30:00Z',
  };

  beforeEach(async () => {
    paymentsRepoMock = {
      getPaymentById: vi.fn().mockResolvedValue(mockPayment),
      listDuplicateCandidates: vi.fn().mockResolvedValue([mockCandidate]),
      listEvidence: vi.fn().mockResolvedValue([mockEvidence]),
      requestUploadIntent: vi.fn().mockResolvedValue({
        storage_key: 'uploads/new-evi.jpg',
        upload_url: 'https://storage.local/upload',
        expires_at: '2026-09-09T15:00:00Z',
      }),
      uploadToPresignedUrl: vi.fn().mockResolvedValue(undefined),
      finalizeEvidence: vi.fn().mockResolvedValue({
        id: 'evi-2',
        business_id: 'biz-1',
        payment_id: 'pay-uuid-777',
        storage_key: 'uploads/new-evi.jpg',
        sha256: 'xyz987',
        mime_type: 'image/jpeg',
        size_bytes: 18,
        evidence_type: 'PAYMENT_RECEIPT',
        capture_source: 'CAMERA',
        captured_at: '2026-09-09T14:35:00Z',
        status: 'UPLOADED',
        created_at: '2026-09-09T14:35:00Z',
      }),
    };

    businessContextMock = {
      hasPermission: vi.fn().mockReturnValue(true),
    };

    await TestBed.configureTestingModule({
      imports: [PaymentDetailPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          SyncOutline,
          InfoCircleOutline,
          WarningOutline,
          FileTextOutline,
          AuditOutline,
          CreditCardOutline,
          PlusOutline,
          WalletOutline,
          DollarOutline,
          MobileOutline,
          BankOutline,
          FileSearchOutline,
          CameraOutline,
          UploadOutline,
          CheckCircleOutline,
          CloseCircleOutline,
        ]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => (key === 'paymentId' ? 'pay-uuid-777' : null),
              },
            },
          },
        },
        { provide: PaymentsRepository, useValue: paymentsRepoMock },
        { provide: BusinessContextService, useValue: businessContextMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PaymentDetailPageComponent);
    component = fixture.componentInstance;
  });

  it('correctly maps candidate status ACTIVE to "Alerta activa" and SUPERSEDED to "Superada por versión posterior"', () => {
    expect(component.formatDuplicateStatus('ACTIVE')).toBe('Alerta activa');
    expect(component.formatDuplicateStatus('SUPERSEDED')).toBe('Superada por versión posterior');
    // Ensure ACTIVE does not map to "Sin alertas"
    expect(component.formatDuplicateStatus('ACTIVE')).not.toBe('Sin alertas');
  });

  it('maps all known backend signals to friendly Spanish and never exposes raw codes', () => {
    const signals = [
      'IDENTICAL_EVIDENCE_SHA',
      'SAME_OPERATION_CODE',
      'SAME_AMOUNT',
      'SAME_METHOD',
      'SAME_CURRENCY',
      'NEAR_OCCURRED_AT',
      'SAME_RECIPIENT',
    ];

    for (const sig of signals) {
      const formatted = component.formatDuplicateSignal(sig);
      expect(formatted).not.toBe(sig);
      expect(formatted.length).toBeGreaterThan(5);
    }

    expect(component.formatDuplicateSignal('IDENTICAL_EVIDENCE_SHA')).toContain('Comprobante duplicado');
    expect(component.formatDuplicateSignal('SAME_OPERATION_CODE')).toContain('código de operación');
    expect(component.formatDuplicateSignal('SAME_AMOUNT')).toContain('importe cobrado');
    expect(component.formatDuplicateSignal('SAME_METHOD')).toContain('medio o canal');
    expect(component.formatDuplicateSignal('SAME_CURRENCY')).toContain('moneda');
    expect(component.formatDuplicateSignal('NEAR_OCCURRED_AT')).toContain('Horario');
    expect(component.formatDuplicateSignal('SAME_RECIPIENT')).toContain('destinatario');
  });

  it('displays duplicate candidates with friendly copy when loaded successfully', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Posibles pagos duplicados detectados');
    expect(el.textContent).toContain('Alerta activa');
    expect(el.textContent).not.toContain('IDENTICAL_EVIDENCE_SHA');
    expect(el.textContent).toContain('Comprobante duplicado');
  });

  it('displays independent error state and READ-only retry when listDuplicateCandidates fails', async () => {
    paymentsRepoMock.listDuplicateCandidates.mockRejectedValue(new Error('Network error on duplicate candidates'));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Payment details are still visible
    expect(el.textContent).toContain('35.00');

    // Duplicate error banner is shown
    const dupBanner = el.querySelector('[data-testid="duplicates-error-banner"]');
    expect(dupBanner).toBeTruthy();
    expect(dupBanner?.textContent).toContain('No pudimos consultar posibles alertas de duplicados');

    // Test retry
    paymentsRepoMock.listDuplicateCandidates.mockResolvedValue([mockCandidate]);
    component.retryDuplicates();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.duplicatesState()).toBe('loaded');
    expect(el.querySelector('[data-testid="duplicates-error-banner"]')).toBeFalsy();
    expect(el.textContent).toContain('Alerta activa');
  });

  it('displays independent error state and READ-only retry when listEvidence fails', async () => {
    paymentsRepoMock.listEvidence.mockRejectedValue(new Error('Storage service error'));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const eviBanner = el.querySelector('[data-testid="evidence-error-banner"]');
    expect(eviBanner).toBeTruthy();
    expect(eviBanner?.textContent).toContain('No pudimos consultar el comprobante asociado');

    // Test retry
    paymentsRepoMock.listEvidence.mockResolvedValue([mockEvidence]);
    component.retryEvidence();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.evidenceState()).toBe('loaded');
    expect(el.querySelector('[data-testid="evidence-error-banner"]')).toBeFalsy();
  });

  it('does NOT render technical UUIDs (payment ID, shift ID, user ID) in the normal merchant view', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Identificador de pago');
    expect(el.textContent).not.toContain('pay-uuid-777');
    expect(el.textContent).not.toContain('shift-uuid-888');
    expect(el.textContent).not.toContain('user-uuid-999');
  });

  it('displays "Sin comprobante adjunto" and separate camera/file CTAs when digital payment has no evidence', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const noEvidenceCard = el.querySelector('[data-testid="no-evidence-capture-box"]');
    expect(noEvidenceCard).toBeTruthy();
    expect(noEvidenceCard?.textContent).toContain('Sin comprobante adjunto');

    const btnCamera = el.querySelector('[data-testid="btn-detail-camera"]');
    expect(btnCamera).toBeTruthy();
    expect(btnCamera?.textContent).toContain('Tomar foto');

    const btnFile = el.querySelector('[data-testid="btn-detail-file"]');
    expect(btnFile).toBeTruthy();
    expect(btnFile?.textContent).toContain('Subir imagen');
  });

  it('uploads evidence cleanly with 3-stage pipeline (hash -> upload -> finalize)', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const file = new File(['test-image-content'], 'voucher.jpg', { type: 'image/jpeg' });
    await component.processEvidenceUpload(file, 'CAMERA');

    expect(paymentsRepoMock.requestUploadIntent).toHaveBeenCalledWith(
      'pay-uuid-777',
      'image/jpeg',
      file.size,
      'CAMERA'
    );
    expect(paymentsRepoMock.uploadToPresignedUrl).toHaveBeenCalled();
    expect(paymentsRepoMock.finalizeEvidence).toHaveBeenCalledWith(
      'pay-uuid-777',
      expect.objectContaining({
        evidence_type: 'PAYMENT_RECEIPT',
        capture_source: 'CAMERA',
      }),
      expect.any(String)
    );
    expect(component.uploadState()).toBe('uploaded');
  });

  it('rejects unsupported file formats without calling backend upload API', async () => {
    const file = new File(['pdf-content'], 'receipt.pdf', { type: 'application/pdf' });
    await component.processEvidenceUpload(file, 'FILE');

    expect(component.uploadState()).toBe('error');
    expect(component.uploadErrorMessage()).toContain('Formato no permitido');
    expect(paymentsRepoMock.requestUploadIntent).not.toHaveBeenCalled();
  });

  it('normalizes image/jpg to image/jpeg when uploading', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);
    const file = new File(['image-content'], 'voucher.jpg', { type: 'image/jpg' });
    await component.processEvidenceUpload(file, 'CAMERA');

    expect(paymentsRepoMock.requestUploadIntent).toHaveBeenCalledWith(
      'pay-uuid-777',
      'image/jpeg',
      file.size,
      'CAMERA'
    );
    expect(component.uploadState()).toBe('uploaded');
  });

  it('idempotent retry: when finalize fails, retry uses the EXACT SAME payload and key without a second upload intent or PUT', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);
    paymentsRepoMock.finalizeEvidence.mockRejectedValueOnce(new Error('Network timeout on finalize'));

    const file = new File(['test-image-content'], 'voucher.jpg', { type: 'image/jpeg' });
    await component.processEvidenceUpload(file, 'CAMERA');

    expect(component.uploadState()).toBe('error');
    expect(paymentsRepoMock.requestUploadIntent).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.uploadToPresignedUrl).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.finalizeEvidence).toHaveBeenCalledTimes(1);

    const firstCallArgs = paymentsRepoMock.finalizeEvidence.mock.calls[0];
    const initialPaymentId = firstCallArgs[0];
    const initialPayload = firstCallArgs[1];
    const initialIdempotencyKey = firstCallArgs[2];

    // Clear call counts for subsequent verification
    paymentsRepoMock.requestUploadIntent.mockClear();
    paymentsRepoMock.uploadToPresignedUrl.mockClear();
    paymentsRepoMock.finalizeEvidence.mockClear();
    paymentsRepoMock.finalizeEvidence.mockResolvedValueOnce(mockEvidence);

    // Trigger retry
    await component.retryUpload();

    // Verify NO second upload intent or PUT was executed
    expect(paymentsRepoMock.requestUploadIntent).not.toHaveBeenCalled();
    expect(paymentsRepoMock.uploadToPresignedUrl).not.toHaveBeenCalled();

    // Verify finalizeEvidence was called with the SAME paymentId, SAME payload, and SAME key
    expect(paymentsRepoMock.finalizeEvidence).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.finalizeEvidence).toHaveBeenCalledWith(
      initialPaymentId,
      initialPayload,
      initialIdempotencyKey
    );
    expect(component.uploadState()).toBe('uploaded');
  });

  it('when PUT fails before finalize, retry requests a fresh upload intent', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);
    paymentsRepoMock.uploadToPresignedUrl.mockRejectedValueOnce(new Error('S3 upload network error'));

    const file = new File(['test-image-content'], 'voucher.jpg', { type: 'image/jpeg' });
    await component.processEvidenceUpload(file, 'FILE');

    expect(component.uploadState()).toBe('error');
    expect(paymentsRepoMock.requestUploadIntent).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.uploadToPresignedUrl).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.finalizeEvidence).not.toHaveBeenCalled();

    // Setup success for retry
    paymentsRepoMock.requestUploadIntent.mockClear();
    paymentsRepoMock.uploadToPresignedUrl.mockClear();
    paymentsRepoMock.uploadToPresignedUrl.mockResolvedValueOnce(undefined);
    paymentsRepoMock.finalizeEvidence.mockResolvedValueOnce(mockEvidence);

    await component.retryUpload();

    // A fresh upload intent was requested
    expect(paymentsRepoMock.requestUploadIntent).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.uploadToPresignedUrl).toHaveBeenCalledTimes(1);
    expect(paymentsRepoMock.finalizeEvidence).toHaveBeenCalledTimes(1);
    expect(component.uploadState()).toBe('uploaded');
  });

  it('hidden inputs have explicit accept="image/jpeg,image/png,image/webp" and camera has capture="environment"', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cameraInput = el.querySelector<HTMLInputElement>('[data-testid="detail-camera-input"]');
    const fileInput = el.querySelector<HTMLInputElement>('[data-testid="detail-file-input"]');

    expect(cameraInput).toBeTruthy();
    expect(cameraInput?.getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
    expect(cameraInput?.getAttribute('capture')).toBe('environment');

    expect(fileInput).toBeTruthy();
    expect(fileInput?.getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
    expect(fileInput?.getAttribute('capture')).toBeNull();
  });
});
