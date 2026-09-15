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
    expect(rootEl.textContent).toContain('Guardado localmente');

    // Fast OCR settles
    await new Promise((resolve) => setTimeout(resolve, 50));
    fixture.detectChanges();

    // Extracted values visible
    expect(rootEl.querySelector('[data-testid="result-amount"]')?.textContent).toContain('35.00');
    expect(rootEl.querySelector('[data-testid="result-operation-code"]')?.textContent).toContain('88776655');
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
});
