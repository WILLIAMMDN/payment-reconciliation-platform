import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  ArrowRightOutline,
  CameraOutline,
  CheckCircleOutline,
  CheckOutline,
  CloseCircleOutline,
  CloseOutline,
  CloudSyncOutline,
  EditOutline,
  InfoCircleOutline,
  SyncOutline,
  UploadOutline,
  WarningOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';

import { PaymentCapturePageComponent } from './payment-capture-page.component';
import { CaptureOrchestratorService } from '../../data-access/capture-orchestrator.service';
import { CaptureQueueRepository } from '../../data-access/capture-queue.repository';
import { CaptureSyncCoordinatorService } from '../../data-access/capture-sync-coordinator.service';
import { InMemoryCaptureQueueRepository } from '../../data-access/in-memory-capture-queue.repository';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { FastReceiptOcrService } from '../../data-access/fast-receipt-ocr.service';

describe('PaymentCapturePageComponent (/payments/capture)', () => {
  let component: PaymentCapturePageComponent;
  let fixture: ComponentFixture<PaymentCapturePageComponent>;
  let queueRepo: InMemoryCaptureQueueRepository;
  let connectivity: ConnectivityService;

  const activeBizSignal = signal('biz-test');

  const mockFastOcr = {
    processReceipt: vi.fn(),
    getSession: vi.fn(),
    clearSession: vi.fn(),
  };

  const mockSyncCoordinator = {
    syncEvents$: new Subject(),
    isSyncing: signal(false),
    syncRecord: vi.fn().mockResolvedValue(true),
    triggerSync: vi.fn().mockResolvedValue(undefined),
  };

  const createTestingModule = async (queryParams: Record<string, string> = {}) => {
    activeBizSignal.set('biz-test');

    mockFastOcr.processReceipt.mockResolvedValue({
      paymentId: 'test-pay',
      status: 'found',
      result: {
        amount: { value: '35.00', confidence: 96 },
        payment_method: { value: 'YAPE', confidence: 98 },
        operation_code: { value: '88776655', confidence: 95 },
        counterparty: { value: 'BODEGA CENTRAL', confidence: 92 },
        currency: { value: 'PEN', confidence: 99 },
        overallConfidence: 96,
        hasGaps: false,
      },
    });

    await TestBed.configureTestingModule({
      imports: [PaymentCapturePageComponent],
      providers: [
        provideRouter([
          { path: 'payments/capture', component: PaymentCapturePageComponent },
          { path: 'payments', component: PaymentCapturePageComponent },
          { path: 'sales/:id', component: PaymentCapturePageComponent },
        ]),
        provideNzIcons([
          ArrowLeftOutline,
          ArrowRightOutline,
          CameraOutline,
          CheckCircleOutline,
          CheckOutline,
          CloseCircleOutline,
          CloseOutline,
          CloudSyncOutline,
          EditOutline,
          InfoCircleOutline,
          SyncOutline,
          UploadOutline,
          WarningOutline,
          WifiOutline,
        ]),
        CaptureOrchestratorService,
        { provide: CaptureQueueRepository, useClass: InMemoryCaptureQueueRepository },
        { provide: CaptureSyncCoordinatorService, useValue: mockSyncCoordinator },
        { provide: FastReceiptOcrService, useValue: mockFastOcr },
        {
          provide: BusinessContextService,
          useValue: {
            activeBusinessId: activeBizSignal,
          },
        },
        {
          provide: NzMessageService,
          useValue: {
            success: vi.fn(),
            error: vi.fn(),
            warning: vi.fn(),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: {
                get: (key: string) => queryParams[key] ?? null,
              },
            },
          },
        },
      ],
    }).compileComponents();

    queueRepo = TestBed.inject(CaptureQueueRepository) as InMemoryCaptureQueueRepository;
    connectivity = TestBed.inject(ConnectivityService);

    connectivity.setMockOnline(true);
    fixture = TestBed.createComponent(PaymentCapturePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  it('opens in STANDALONE context by default and renders live viewfinder without a fake sale', async () => {
    await createTestingModule();

    expect(component.entryContext().type).toBe('STANDALONE');
    const rootEl = fixture.nativeElement as HTMLElement;

    // Viewfinder is visible
    expect(rootEl.querySelector('[data-testid="capture-viewfinder"]')).not.toBeNull();
    // Result card is not yet displayed
    expect(rootEl.querySelector('[data-testid="capture-result-card"]')).toBeNull();
    // Mode badge says "Cobro Digital"
    expect(rootEl.textContent).toContain('Cobro Digital');
  });

  it('completes standalone capture: acquires image -> instant result card rendered immediately', async () => {
    await createTestingModule();

    const fakeFile = new File(['mock-yape-evidence'], 'yape_comprobante.jpg', {
      type: 'image/jpeg',
    });

    await component.onImageAcquired({
      file: fakeFile,
      source: 'CAMERA',
      methodHint: 'YAPE',
    });
    fixture.detectChanges();

    // Session is active
    expect(component.hasActiveSession()).toBe(true);
    expect(component.activeSession()).toBeTruthy();

    const rootEl = fixture.nativeElement as HTMLElement;
    // Viewfinder replaced by result card
    expect(rootEl.querySelector('[data-testid="capture-viewfinder"]')).toBeNull();
    const resultCard = rootEl.querySelector('[data-testid="capture-result-card"]');
    expect(resultCard).not.toBeNull();

    // Invariant check: Banner copy confirms captured status
    expect(rootEl.textContent).toContain('Comprobante capturado');
    expect(rootEl.textContent).toContain('Evidencia preservada de forma duradera');
    expect(rootEl.textContent).toContain('Comprobante guardado localmente · Analizando');

    // Fast OCR settles
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    expect(rootEl.textContent).toContain('Revisa los datos antes de registrar el cobro');

    // Extracted values visible
    expect(rootEl.querySelector('[data-testid="result-amount"]')?.textContent).toContain('35.00');
    expect(rootEl.querySelector('[data-testid="result-operation-code"]')?.textContent).toContain('88776655');
  });

  it('allows user to confirm standalone capture and transitions state', async () => {
    await createTestingModule();

    const fakeFile = new File(['mock-yape-evidence'], 'yape.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    const sessionId = component.activeSession()!.clientCaptureId;

    // Trigger confirmation via component handler
    await component.onConfirmCapture({
      amount: '35.00',
      method: 'YAPE',
      operationCode: '88776655',
    });
    fixture.detectChanges();

    const stored = await queueRepo.getById(sessionId);
    expect(stored?.operatorConfirmed).toBe(true);
    expect(stored?.stage).toBe('PENDING_PAYMENT_CREATION');
  });

  it('regression: offline confirmation durably preserves PENDING_PAYMENT_CREATION with offline banner and no error banner', async () => {
    await createTestingModule();
    connectivity.setMockOnline(false);

    const fakeFile = new File(['mock-offline-yape'], 'offline_yape.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    const sessionId = component.activeSession()!.clientCaptureId;

    await component.onConfirmCapture({
      amount: '35.00',
      method: 'YAPE',
      operationCode: '88776655',
    });
    fixture.detectChanges();

    // Durable queue state in repo
    const stored = await queueRepo.getById(sessionId);
    expect(stored?.operatorConfirmed).toBe(true);
    expect(stored?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(stored?.retryCount).toBe(0);
    expect(stored?.lastError).toBeNull();

    // UI state: renders offline pending-sync banner, no error note
    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.querySelector('[data-testid="status-offline"]')).not.toBeNull();
    expect(rootEl.textContent).toContain('Datos confirmados · Pendiente de sincronización');
    expect(rootEl.querySelector('[data-testid="sync-error-note"]')).toBeNull();
    expect(rootEl.querySelector('[data-testid="status-error"]')).toBeNull();
  });

  it('17. Background sync event updates visible UI to final SYNCED state', async () => {
    await createTestingModule();

    const fakeFile = new File(['mock-yape-evidence'], 'yape.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    const sessionId = component.activeSession()!.clientCaptureId;

    // Simulate record marked SYNCED in repository
    const record = await queueRepo.getById(sessionId);
    await queueRepo.save({
      ...record!,
      stage: 'SYNCED',
      syncedAt: new Date().toISOString(),
    });

    // Emit sync event
    mockSyncCoordinator.syncEvents$.next({
      recordId: sessionId,
      businessId: 'biz-test',
      stage: 'SYNCED',
      status: 'success',
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    fixture.detectChanges();

    // UI reflects SYNCED
    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.textContent).toContain('Cobro registrado · Evidencia sincronizada');
    expect(rootEl.querySelector('[data-testid="btn-edit-link"]')).toBeNull();
  });

  it('opens in SALE context when query params are provided and preserves linked sale context', async () => {
    await createTestingModule({
      saleId: 'sale-abc-123',
      saleNumber: 'V-00100',
      totalAmount: '45.00',
      method: 'PLIN',
      paymentId: 'pay-xyz-789',
    });

    expect(component.entryContext().type).toBe('SALE');
    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.textContent).toContain('V-00100');

    const fakeFile = new File(['sale-plin-evidence'], 'plin.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({
      file: fakeFile,
      source: 'CAMERA',
    });
    fixture.detectChanges();

    const inQueue = await queueRepo.getById(component.activeSession()!.clientCaptureId);
    expect(inQueue?.entryContext.type).toBe('SALE');
    if (inQueue?.entryContext.type === 'SALE') {
      expect(inQueue.entryContext.saleId).toBe('sale-abc-123');
    }
  });

  it('supports "Capturar otro" returning immediately to viewfinder for continuous work rhythm', async () => {
    await createTestingModule();

    const fakeFile = new File(['img'], 'rec.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    fixture.detectChanges();

    expect(component.hasActiveSession()).toBe(true);

    // Operator clicks "Capturar otro"
    component.onCaptureAnother();
    fixture.detectChanges();

    // Session cleared and viewfinder immediately open again
    expect(component.hasActiveSession()).toBe(false);
    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.querySelector('[data-testid="capture-viewfinder"]')).not.toBeNull();
  });

  it('surfaces StoragePreservationError if local IndexedDB storage fails', async () => {
    await createTestingModule();

    queueRepo.setSimulateQuotaError(true);
    const fakeFile = new File(['img'], 'rec.jpg', { type: 'image/jpeg' });

    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    fixture.detectChanges();

    expect(component.captureError()).toContain('Error de almacenamiento local');
    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.querySelector('[data-testid="storage-error-banner"]')).not.toBeNull();
  });

  it('regression: browser refresh + resume restores pending WAITING_CONFIRMATION capture automatically', async () => {
    await createTestingModule();

    const fakeFile = new File(['refresh-evidence'], 'rec.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    const initialSessionId = component.activeSession()!.clientCaptureId;
    expect(component.activeSession()?.stage).toBe('WAITING_CONFIRMATION');

    // Simulate browser reload: create a new component fixture using the existing TestBed/queueRepo
    const orchestrator = TestBed.inject(CaptureOrchestratorService);
    orchestrator.clearSession();
    expect(orchestrator.currentSession()).toBeNull();

    const newFixture = TestBed.createComponent(PaymentCapturePageComponent);
    const newComponent = newFixture.componentInstance;
    newComponent.ngOnInit();
    await new Promise((resolve) => setTimeout(resolve, 50));
    newFixture.detectChanges();

    // Verify session was restored automatically on reload/ngOnInit
    expect(newComponent.hasActiveSession()).toBe(true);
    expect(newComponent.activeSession()?.clientCaptureId).toBe(initialSessionId);
    expect(newComponent.activeSession()?.stage).toBe('WAITING_CONFIRMATION');
    expect(newComponent.activeSession()?.operatorConfirmed).toBe(false);

    const rootEl = newFixture.nativeElement as HTMLElement;
    expect(rootEl.querySelector('[data-testid="capture-result-card"]')).not.toBeNull();
    expect(rootEl.querySelector('[data-testid="btn-confirm-capture"]')).not.toBeNull();
    expect(rootEl.querySelector('[data-testid="result-amount"]')?.textContent).toContain('35.00');
  });

  it('regression: capture-another preserves unconfirmed draft and allows operator to resume review from banner', async () => {
    await createTestingModule();

    const fakeFile = new File(['draft-evidence'], 'rec1.jpg', { type: 'image/jpeg' });
    await component.onImageAcquired({ file: fakeFile, source: 'CAMERA' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    const firstCaptureId = component.activeSession()!.clientCaptureId;
    expect(component.activeSession()?.stage).toBe('WAITING_CONFIRMATION');

    // Operator clicks "Capturar otro"
    component.onCaptureAnother();
    fixture.detectChanges();

    // Viewfinder is active again
    expect(component.hasActiveSession()).toBe(false);
    const rootEl = fixture.nativeElement as HTMLElement;
    expect(rootEl.querySelector('[data-testid="capture-viewfinder"]')).not.toBeNull();

    // Unconfirmed capture is not abandoned: pending review counter and banner are visible
    expect(component.pendingReviewCount()).toBe(1);
    const counterBtn = rootEl.querySelector('[data-testid="pending-review-counter"]');
    expect(counterBtn?.textContent).toContain('1 por confirmar');

    const reviewBanner = rootEl.querySelector('[data-testid="pending-review-banner"]');
    expect(reviewBanner).not.toBeNull();
    expect(reviewBanner?.textContent).toContain('Tienes 1 comprobante(s) pendiente(s)');

    // Operator clicks "Revisar comprobante" button to resume confirmation
    const resumeBtn = rootEl.querySelector('[data-testid="btn-resume-pending-review"]') as HTMLButtonElement;
    expect(resumeBtn).not.toBeNull();
    await component.onResumePendingReview();
    fixture.detectChanges();

    // Session is restored to result card
    expect(component.hasActiveSession()).toBe(true);
    expect(component.activeSession()?.clientCaptureId).toBe(firstCaptureId);
    expect(rootEl.querySelector('[data-testid="capture-result-card"]')).not.toBeNull();

    // Operator confirms the draft
    await component.onConfirmCapture({
      amount: '35.00',
      method: 'YAPE',
    });
    fixture.detectChanges();

    const confirmedRecord = await queueRepo.getById(firstCaptureId);
    expect(confirmedRecord?.operatorConfirmed).toBe(true);
    expect(confirmedRecord?.stage).toBe('PENDING_PAYMENT_CREATION');
    expect(component.pendingReviewCount()).toBe(0);
  });
});
