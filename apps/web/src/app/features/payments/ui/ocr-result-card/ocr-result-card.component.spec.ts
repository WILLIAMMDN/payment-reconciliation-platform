import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CameraOutline,
  CheckOutline,
  ClockCircleOutline,
  CloseCircleOutline,
  EditOutline,
  ExclamationCircleOutline,
  EyeOutline,
  FileTextOutline,
  InfoCircleOutline,
  SyncOutline,
  WarningOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OcrResultCardComponent } from './ocr-result-card.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import {
  EvidenceExtractionRead,
  PaymentEvidenceRead,
} from '../../data-access/payments-http.models';

describe('OcrResultCardComponent', () => {
  let component: OcrResultCardComponent;
  let fixture: ComponentFixture<OcrResultCardComponent>;
  let paymentsRepoMock: {
    listEvidence: ReturnType<typeof vi.fn>;
    getEvidenceExtraction: ReturnType<typeof vi.fn>;
  };
  let isOnlineSignal: ReturnType<typeof signal<boolean>>;
  let businessContextMock: {
    hasPermission: ReturnType<typeof vi.fn>;
  };
  let router: Router;

  const mockUploadedEvidence: PaymentEvidenceRead = {
    id: 'evi-uuid-1',
    business_id: 'biz-1',
    payment_id: 'pay-uuid-1',
    storage_key: 'business/biz-1/evidence/evi-1.jpg',
    sha256: 'a'.repeat(64),
    mime_type: 'image/jpeg',
    size_bytes: 1024,
    evidence_type: 'PAYMENT_RECEIPT',
    capture_source: 'CAMERA',
    status: 'UPLOADED',
    captured_at: '2026-09-09T10:00:00Z',
    created_at: '2026-09-09T10:01:00Z',
  };

  const mockProcessingEvidence: PaymentEvidenceRead = {
    ...mockUploadedEvidence,
    status: 'PROCESSING',
  };

  const mockExtractedEvidence: PaymentEvidenceRead = {
    ...mockUploadedEvidence,
    status: 'EXTRACTED',
  };

  const mockFailedEvidence: PaymentEvidenceRead = {
    ...mockUploadedEvidence,
    status: 'FAILED',
  };

  const mockReviewedEvidence: PaymentEvidenceRead = {
    ...mockUploadedEvidence,
    status: 'REVIEWED',
  };

  const mockExtractionRead: EvidenceExtractionRead = {
    evidence_id: 'evi-uuid-1',
    status: 'EXTRACTED',
    engine: 'tesseract',
    engine_version: '5.3.0',
    fields: {
      payment_method: { value: 'YAPE', confidence: 96 },
      amount: { value: '50.00', confidence: 94 },
      currency: { value: 'PEN', confidence: 94 },
      operation_code: { value: '123456789', confidence: 91 },
      recipient: { value: 'Comercial ABC', confidence: 82 },
      occurred_at: { value: '2026-09-09T20:10:00Z', confidence: 88 },
    },
    overall_confidence: 87,
    error_code: null,
    created_at: '2026-09-09T10:01:00Z',
    completed_at: '2026-09-09T10:01:03Z',
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    isOnlineSignal = signal<boolean>(true);

    paymentsRepoMock = {
      listEvidence: vi.fn(),
      getEvidenceExtraction: vi.fn(),
    };

    businessContextMock = {
      hasPermission: vi.fn().mockReturnValue(true),
    };

    await TestBed.configureTestingModule({
      imports: [OcrResultCardComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          CameraOutline,
          CheckOutline,
          ClockCircleOutline,
          CloseCircleOutline,
          EditOutline,
          ExclamationCircleOutline,
          EyeOutline,
          FileTextOutline,
          InfoCircleOutline,
          SyncOutline,
          WarningOutline,
          WifiOutline,
        ]),
        { provide: PaymentsRepository, useValue: paymentsRepoMock },
        { provide: BusinessContextService, useValue: businessContextMock },
        {
          provide: ConnectivityService,
          useValue: {
            isOnline: isOnlineSignal,
          },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(OcrResultCardComponent);
    component = fixture.componentInstance;
    component.paymentId = 'pay-uuid-1';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should create component and initialize', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([]);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    expect(component).toBeTruthy();
    expect(component.cardState()).toBe('no-evidence');
    expect(component.isPollingActive()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Sin comprobante adjunto');
  });

  it('UPLOADED -> starts polling and displays "Comprobante recibido"', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([mockUploadedEvidence]);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(paymentsRepoMock.listEvidence).toHaveBeenCalledWith('pay-uuid-1');
    expect(component.cardState()).toBe('uploaded');

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Comprobante recibido');
    expect(component.isPollingActive()).toBe(true);
  });

  it('PROCESSING -> continues polling periodically and displays "Analizando comprobante..."', async () => {
    // First poll returns UPLOADED
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockUploadedEvidence]);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('uploaded');

    // Second poll returns PROCESSING
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockProcessingEvidence]);
    await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    fixture.detectChanges();

    expect(component.cardState()).toBe('processing');
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Analizando comprobante...');
    expect(component.isPollingActive()).toBe(true);
  });

  it('EXTRACTED -> stops polling, fetches extraction, displays fields and overall confidence', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockUploadedEvidence]);
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValue(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    expect(component.cardState()).toBe('uploaded');

    await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    fixture.detectChanges();

    expect(component.cardState()).toBe('extracted');
    expect(component.isPollingActive()).toBe(false);
    expect(paymentsRepoMock.getEvidenceExtraction).toHaveBeenCalledWith('pay-uuid-1', 'evi-uuid-1');

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Datos detectados');
    expect(el.textContent).toContain('Comprobante analizado');
    expect(el.textContent).toContain('Confianza general:');
    expect(el.textContent).toContain('Alta · 87%');
    expect(el.textContent).toContain('Es una estimación de lectura del comprobante, no una confirmación del pago.');

    // Verify fields
    expect(el.textContent).toContain('Yape');
    expect(el.textContent).toContain('Alta · 96%');
    expect(el.textContent).toContain('S/ 50.00');
    expect(el.textContent).toContain('Alta · 94%');
    expect(el.textContent).toContain('123456789');
    expect(el.textContent).toContain('Alta · 91%');
    expect(el.textContent).toContain('Comercial ABC');
    expect(el.textContent).toContain('Media · 82%');
  });

  it('FAILED -> stops polling and converts error_code into safe copy', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockFailedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce({
      ...mockExtractionRead,
      status: 'FAILED',
      error_code: 'OCR_NO_TEXT',
      overall_confidence: 0,
    });

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('failed');
    expect(component.isPollingActive()).toBe(false);

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No pudimos leer este comprobante');
    expect(text).toContain('No encontramos texto legible en la imagen.');
    expect(text).not.toContain('OCR_NO_TEXT'); // Raw internal code is never shown to user
  });

  it('timeout frontend does NOT mark Evidence as FAILED, shows timeout copy and refresh button', async () => {
    // Keep returning UPLOADED
    paymentsRepoMock.listEvidence.mockResolvedValue([mockUploadedEvidence]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    // Advance through max attempts
    for (let i = 1; i < component.MAX_POLL_ATTEMPTS; i++) {
      await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    }
    fixture.detectChanges();

    expect(component.cardState()).toBe('timeout');
    expect(component.isPollingActive()).toBe(false);
    expect(component.evidence()?.status).toBe('UPLOADED'); // Invariant: NOT marked FAILED!

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No terminó de analizarse todavía.');

    const btnRefresh = fixture.nativeElement.querySelector('[data-testid="btn-refresh-status"]') as HTMLButtonElement;
    expect(btnRefresh).toBeTruthy();

    // Clicking refresh resumes polling
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    btnRefresh.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('extracted');
  });

  it('destroy component cancels timer and stops polling immediately', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([mockUploadedEvidence]);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    expect(component.isPollingActive()).toBe(true);

    // Destroy component
    fixture.destroy();

    const callsBefore = paymentsRepoMock.listEvidence.mock.calls.length;
    await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS * 3);

    expect(paymentsRepoMock.listEvidence.mock.calls.length).toBe(callsBefore);
  });

  it('offline stops polling and shows offline copy; reconnect allows controlled refresh', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValue([mockUploadedEvidence]);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    expect(component.isPollingActive()).toBe(true);

    // Connectivity drops
    isOnlineSignal.set(false);
    await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    fixture.detectChanges();

    expect(component.cardState()).toBe('offline');
    expect(component.isPollingActive()).toBe(false);

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Sin conexión');
    expect(text).toContain(
      'Sin conexión. Volveremos a consultar el análisis cuando tengas conexión.'
    );

    // Restoring connection and clicking refresh restarts polling
    isOnlineSignal.set(true);
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    const btnRetry = fixture.nativeElement.querySelector('[data-testid="btn-retry-offline"]') as HTMLButtonElement;
    expect(btnRetry).toBeTruthy();
    btnRetry.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('extracted');
  });

  it('EXTRACTED displays null field as "No detectado" cleanly without confusing rows', async () => {
    const extractionWithNulls: EvidenceExtractionRead = {
      ...mockExtractionRead,
      fields: {
        payment_method: null,
        amount: null,
        currency: null,
        operation_code: null,
        recipient: null,
        occurred_at: null,
      },
      overall_confidence: null,
    };

    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(extractionWithNulls);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('extracted');
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Datos detectados');
    expect(text).toContain('No detectado');
  });

  it('confidence presentation formats: 85 => Alta, 84 => Media, 60 => Media, 59 => Baja', () => {
    expect(component.getConfidenceText(85)).toBe('Alta · 85%');
    expect(component.getConfidenceText(84)).toBe('Media · 84%');
    expect(component.getConfidenceText(60)).toBe('Media · 60%');
    expect(component.getConfidenceText(59)).toBe('Baja · 59%');
  });

  it('amount remains exact string and does not convert or mutate', () => {
    const formatted = component.formatFieldAmount('150.25', 'PEN');
    expect(formatted).toBe('S/ 150.25');

    const formattedUsd = component.formatFieldAmount('99.90', 'USD');
    expect(formattedUsd).toBe('$ 99.90');

    expect(component.formatFieldAmount(null)).toBe('No detectado');
  });

  it('never displays copy "confirmado" for funds or payment', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const rendered = (fixture.nativeElement as HTMLElement).textContent?.toLowerCase() || '';
    expect(rendered).not.toContain('pago confirmado');
    expect(rendered).not.toContain('fondos confirmados');
    expect(rendered).not.toContain('banco verificado');
    expect(rendered).not.toContain('yape confirmado');
  });

  it('backend extraction result is authority and is loaded directly from API', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.extraction()).toEqual(mockExtractionRead);
  });

  it('exact initial evidence identity: initialEvidenceId=A, list returns only B => B never appears as analysis of A', async () => {
    component.initialEvidenceId = 'evi-uuid-1'; // Requested Evidence A
    const mockEvidenceB: PaymentEvidenceRead = {
      ...mockUploadedEvidence,
      id: 'evi-uuid-B',
      storage_key: 'business/biz-1/evidence/evi-B.jpg',
      status: 'EXTRACTED',
    };

    // listEvidence returns ONLY Evidence B (Evidence A is not yet visible in the list)
    paymentsRepoMock.listEvidence.mockResolvedValue([mockEvidenceB]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Invariant: B is NEVER substituted for A
    expect(component.evidence()).toBeNull();
    expect(component.extraction()).toBeNull();
    expect(component.cardState()).not.toBe('extracted');
    expect(paymentsRepoMock.getEvidenceExtraction).not.toHaveBeenCalled();

    const rendered = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(rendered).not.toContain('evi-uuid-B');
    expect(rendered).not.toContain('50.00');

    // Subsequent poll: still only B
    await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    fixture.detectChanges();
    expect(component.evidence()).toBeNull();
    expect(component.extraction()).toBeNull();

    // Next poll: Evidence A finally appears in list along with B
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockEvidenceB, mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    fixture.detectChanges();

    // Now Evidence A is authoritatively matched and loaded
    expect(component.evidence()?.id).toBe('evi-uuid-1');
    expect(component.cardState()).toBe('extracted');
    expect(paymentsRepoMock.getEvidenceExtraction).toHaveBeenCalledWith('pay-uuid-1', 'evi-uuid-1');
  });

  it('missing initialEvidenceId safely reaches timeout without adopting other evidence', async () => {
    component.initialEvidenceId = 'evi-uuid-1';
    const mockEvidenceB: PaymentEvidenceRead = {
      ...mockUploadedEvidence,
      id: 'evi-uuid-B',
      status: 'EXTRACTED',
    };

    paymentsRepoMock.listEvidence.mockResolvedValue([mockEvidenceB]);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    for (let i = 1; i < component.MAX_POLL_ATTEMPTS; i++) {
      await vi.advanceTimersByTimeAsync(component.POLL_INTERVAL_MS);
    }
    fixture.detectChanges();

    expect(component.cardState()).toBe('timeout');
    expect(component.evidence()).toBeNull();
    expect(paymentsRepoMock.getEvidenceExtraction).not.toHaveBeenCalled();
  });

  it('extraction GET failure does NOT show empty success UI, transitions to load-error state without mutating backend status to FAILED', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockRejectedValueOnce(new Error('500 Server Error'));

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('load-error');
    // Invariant: evidence backend status is preserved, NOT converted to FAILED
    expect(component.evidence()?.status).toBe('EXTRACTED');
    expect(component.extraction()).toBeNull();

    const el = fixture.nativeElement as HTMLElement;
    // Success section with detected fields MUST NOT be shown
    expect(el.querySelector('[data-testid="extracted-results-section"]')).toBeNull();
    expect(el.querySelector('[data-testid="ocr-failed-box"]')).toBeNull();

    // Load error state box is displayed with safe retryable message
    const loadErrorBox = el.querySelector('[data-testid="ocr-load-error-box"]');
    expect(loadErrorBox).not.toBeNull();
    expect(loadErrorBox?.textContent).toContain('El análisis terminó, pero no pudimos cargar el resultado.');
    expect(loadErrorBox?.textContent).toContain('Volver a intentar');

    // Status pill in header indicates pending result, not success
    expect(el.querySelector('[data-testid="pill-load-error"]')).not.toBeNull();
  });

  it('extraction retry: clicking "Volver a intentar" refetches extraction and transitions to extracted on success', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockRejectedValueOnce(new Error('Network failure'));

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('load-error');

    const btnRetry = fixture.nativeElement.querySelector('[data-testid="btn-retry-extraction"]') as HTMLButtonElement;
    expect(btnRetry).toBeTruthy();

    // Subsequent retry succeeds
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    btnRetry.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('extracted');
    expect(component.extraction()).toEqual(mockExtractionRead);
    expect(fixture.nativeElement.querySelector('[data-testid="extracted-results-section"]')).not.toBeNull();
  });

  it('REVIEWED semantics: displays "Comprobante revisado" and labels fields as "Lectura OCR original" (never "Resultado revisado")', async () => {
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockReviewedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(component.cardState()).toBe('extracted');
    expect(component.isReviewed()).toBe(true);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Comprobante revisado');
    expect(el.textContent).toContain('Lectura OCR original');
    expect(el.textContent).not.toContain('Resultado revisado');
    expect(el.querySelector('[data-testid="reviewed-origin-tag"]')).not.toBeNull();

    // Copy invariants: never show confirmation claims
    const rendered = el.textContent?.toLowerCase() || '';
    expect(rendered).not.toContain('pago confirmado');
    expect(rendered).not.toContain('fondos confirmados');
    expect(rendered).not.toContain('plin confirmado');
    expect(rendered).not.toContain('banco verificó');
  });

  it('EXTRACTED shows "Revisar datos" CTA when permitted and navigates on click', async () => {
    businessContextMock.hasPermission.mockReturnValue(true);
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const reviewBtn = el.querySelector('[data-testid="btn-review-evidence"]') as HTMLButtonElement;
    expect(reviewBtn).not.toBeNull();
    expect(reviewBtn.textContent).toContain('Revisar datos');

    reviewBtn.click();
    expect(router.navigate).toHaveBeenCalledWith([
      '/payments',
      'pay-uuid-1',
      'evidence',
      'evi-uuid-1',
      'review',
    ]);
  });

  it('permission absent hides "Revisar datos" CTA even when evidence is EXTRACTED', async () => {
    businessContextMock.hasPermission.mockReturnValue(false);
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockExtractedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="btn-review-evidence"]')).toBeNull();
  });

  it('REVIEWED shows "Ver revisión" button when permitted and navigates on click', async () => {
    businessContextMock.hasPermission.mockReturnValue(true);
    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockReviewedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockExtractionRead);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const viewBtn = el.querySelector('[data-testid="btn-view-review"]') as HTMLButtonElement;
    expect(viewBtn).not.toBeNull();
    expect(viewBtn.textContent).toContain('Ver revisión');

    viewBtn.click();
    expect(router.navigate).toHaveBeenCalledWith([
      '/payments',
      'pay-uuid-1',
      'evidence',
      'evi-uuid-1',
      'review',
    ]);
  });

  it('FAILED with OCR failure (OCR_NO_TEXT) offers "Revisar manualmente" when permitted', async () => {
    businessContextMock.hasPermission.mockReturnValue(true);
    const mockFailedEvidence: PaymentEvidenceRead = {
      ...mockUploadedEvidence,
      status: 'FAILED',
    };
    const mockFailedExtraction: EvidenceExtractionRead = {
      ...mockExtractionRead,
      status: 'FAILED',
      error_code: 'OCR_NO_TEXT',
    };

    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockFailedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockFailedExtraction);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const manualBtn = el.querySelector('[data-testid="btn-review-failed"]') as HTMLButtonElement;
    expect(manualBtn).not.toBeNull();
    expect(manualBtn.textContent).toContain('Revisar manualmente');

    manualBtn.click();
    expect(router.navigate).toHaveBeenCalledWith([
      '/payments',
      'pay-uuid-1',
      'evidence',
      'evi-uuid-1',
      'review',
    ]);
  });

  it('FAILED with integrity error (STORAGE_HASH_MISMATCH) does NOT offer manual review', async () => {
    businessContextMock.hasPermission.mockReturnValue(true);
    const mockFailedEvidence: PaymentEvidenceRead = {
      ...mockUploadedEvidence,
      status: 'FAILED',
    };
    const mockIntegrityExtraction: EvidenceExtractionRead = {
      ...mockExtractionRead,
      status: 'FAILED',
      error_code: 'STORAGE_HASH_MISMATCH',
    };

    paymentsRepoMock.listEvidence.mockResolvedValueOnce([mockFailedEvidence]);
    paymentsRepoMock.getEvidenceExtraction.mockResolvedValueOnce(mockIntegrityExtraction);

    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="btn-review-failed"]')).toBeNull();
    expect(el.textContent).toContain('No pudimos validar el archivo del comprobante.');
  });
});
