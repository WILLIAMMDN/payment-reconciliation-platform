import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckOutline,
  ClockCircleOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
  FileTextOutline,
  InfoCircleOutline,
  SyncOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OcrResultCardComponent } from './ocr-result-card.component';
import { PaymentsRepository } from '../../data-access/payments.repository';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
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

    await TestBed.configureTestingModule({
      imports: [OcrResultCardComponent],
      providers: [
        provideNzIcons([
          CheckOutline,
          ClockCircleOutline,
          CloseCircleOutline,
          ExclamationCircleOutline,
          FileTextOutline,
          InfoCircleOutline,
          SyncOutline,
          WifiOutline,
        ]),
        { provide: PaymentsRepository, useValue: paymentsRepoMock },
        {
          provide: ConnectivityService,
          useValue: {
            isOnline: isOnlineSignal,
          },
        },
      ],
    }).compileComponents();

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
});
