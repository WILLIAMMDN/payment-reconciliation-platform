import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  ArrowRightOutline,
  CheckOutline,
  CheckCircleOutline,
  DollarOutline,
  MobileOutline,
  CreditCardOutline,
  BankOutline,
  ExclamationCircleOutline,
  CloseCircleOutline,
  InfoCircleOutline,
  SyncOutline,
  WalletOutline,
  CameraOutline,
  UploadOutline,
  WifiOutline,
  FileTextOutline,
  FileSearchOutline,
  UpOutline,
  PlusOutline,
  EyeOutline,
  CloseOutline,
  UnlockOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { of } from 'rxjs';

import { NewSalePageComponent } from './new-sale-page.component';
import { SalesRepository } from '../../data-access/sales.repository';
import { InMemorySalesRepository } from '../../data-access/in-memory-sales.repository';
import { PaymentsRepository } from '../../../payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../../payments/data-access/in-memory-payments.repository';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ShiftsApiService } from '../../../../core/shifts/shifts-api.service';
import { EvidenceFinalizeRequest } from '../../../payments/data-access/payments-http.models';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';

describe('NewSalePageComponent', () => {
  let component: NewSalePageComponent;
  let fixture: ComponentFixture<NewSalePageComponent>;
  let salesRepo: SalesRepository;
  let paymentsRepo: PaymentsRepository;
  let shiftContext: ShiftContextService;
  let connectivity: ConnectivityService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NewSalePageComponent],
      providers: [
        provideRouter([{ path: 'sales', component: NewSalePageComponent }]),
        provideNzIcons([
          ArrowLeftOutline,
          ArrowRightOutline,
          CheckOutline,
          CheckCircleOutline,
          DollarOutline,
          MobileOutline,
          CreditCardOutline,
          BankOutline,
          ExclamationCircleOutline,
          CloseCircleOutline,
          InfoCircleOutline,
          SyncOutline,
          WalletOutline,
          CameraOutline,
          UploadOutline,
          WifiOutline,
          FileTextOutline,
          FileSearchOutline,
          UpOutline,
          PlusOutline,
          EyeOutline,
          CloseOutline,
          UnlockOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
        {
          provide: ShiftsApiService,
          useValue: {
            getCurrentShift: () =>
              of({
                id: 'shift-123',
                business_id: 'biz-1',
                register_id: 'reg-1',
                opened_by_user_id: 'user-1',
                opened_at: new Date().toISOString(),
                closed_by_user_id: null,
                closed_at: null,
                opening_cash: '150.00',
                currency: 'PEN',
                status: 'OPEN',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
            openShift: () => of(null),
          },
        },
        {
          provide: NzMessageService,
          useValue: {
            success: (msg: string) => recordedMessages.push({ type: 'success', msg }),
            error: (msg: string) => recordedMessages.push({ type: 'error', msg }),
            warning: (msg: string) => recordedMessages.push({ type: 'warning', msg }),
          },
        },
      ],
    }).compileComponents();

    recordedMessages = [];
    salesRepo = TestBed.inject(SalesRepository);
    paymentsRepo = TestBed.inject(PaymentsRepository);
    shiftContext = TestBed.inject(ShiftContextService);
    connectivity = TestBed.inject(ConnectivityService);
    connectivity.setMockOnline(true);

    // Initialize with open shift by default
    shiftContext.currentShift.set({
      id: 'shift-123',
      business_id: 'biz-1',
      register_id: 'reg-1',
      opened_by_user_id: 'user-1',
      opened_at: new Date().toISOString(),
      closed_by_user_id: null,
      closed_at: null,
      opening_cash: '150.00',
      currency: 'PEN',
      status: 'OPEN',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    fixture = TestBed.createComponent(NewSalePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  let recordedMessages: { type: string; msg: string }[] = [];

  it('should create new sale page component', () => {
    expect(component).toBeTruthy();
  });

  it('should default to S/ 25.00 and YAPE as requested in scenario', () => {
    expect(component.amountInput()).toBe('25.00');
    expect(component.selectedMethod()).toBe('YAPE');
    expect(component.normalizedAmount()).toBe('25.00');
    expect(component.isValidAmount()).toBe(true);
    expect(component.formattedPreview()).toBe('S/ 25.00');
  });

  it('should show shift warning when shift is not open', () => {
    shiftContext.currentShift.set(null);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Abrir caja primero');
    expect(component.isShiftOpen()).toBe(false);
  });

  it('should update amount when quick chips are clicked', () => {
    component.setQuickAmount(50);
    expect(component.amountInput()).toBe('50.00');
    expect(component.normalizedAmount()).toBe('50.00');
    expect(component.formattedPreview()).toBe('S/ 50.00');
  });

  it('should submit sale and update repository with RECORDED status', async () => {
    const initialSalesCount = salesRepo.getSales()().length;
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();

    const currentSales = salesRepo.getSales()();
    expect(currentSales.length).toBe(initialSalesCount + 1);
    expect(currentSales[0].totalAmount).toBe('25.00');
    expect(currentSales[0].primaryPaymentMethod).toBe('YAPE');
    expect(currentSales[0].status).toBe('RECORDED');
  });

  it('should execute cash payment when method is CASH', async () => {
    component.amountInput.set('40.00');
    component.selectedMethod.set('CASH');

    const paymentSpy = vi.spyOn(paymentsRepo, 'recordCashPayment');

    await component.submitSale();

    expect(paymentSpy).toHaveBeenCalled();
    const callArgs = paymentSpy.mock.calls[0];
    // recordCashPayment(saleId, saleNumber, amount, currency, idempotencyKey)
    expect(typeof callArgs[0]).toBe('string');
    expect(typeof callArgs[1]).toBe('string');
    expect(callArgs[2]).toBe('40.00');
    expect(callArgs[3]).toBe('PEN');
  });

  it('should render clean merchant-facing success view without technical sale UUID for cash sales', async () => {
    component.amountInput.set('40.00');
    component.selectedMethod.set('CASH');

    await component.submitSale();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Cobro Registrado en Gaveta');
    expect(el.textContent).toContain('registrada con éxito');
    expect(el.querySelector('[data-testid="link-view-sale"]')).not.toBeNull();
    expect(el.textContent).not.toContain('ID Venta:');
    const createdSale = component.createdSaleContext();
    expect(createdSale).toBeTruthy();
    if (createdSale?.id) {
      expect(el.textContent).not.toContain(createdSale.id.slice(0, 8));
    }
  });

  it('should maintain idempotency key on retry', async () => {
    const tracker = component['saleIdempotency'];
    const initialKey = tracker.getOrCreateKey();

    // Simulating retry
    const retryKey = tracker.getKeyForRetry();
    expect(retryKey).toBe(initialKey);

    // Refreshing gives a new key
    const newKey = tracker.refreshKey();
    expect(newKey).not.toBe(initialKey);
  });

  it('should retry cash payment reusing idempotency key without creating a second sale (A6)', async () => {
    component.amountInput.set('50.00');
    component.selectedMethod.set('CASH');

    let saleCount = 0;
    const originalCreateSale = salesRepo.createSale.bind(salesRepo);
    vi.spyOn(salesRepo, 'createSale').mockImplementation(async (dto, key) => {
      saleCount++;
      return originalCreateSale(dto, key);
    });

    let paymentAttempt = 0;
    const capturedKeys: string[] = [];
    vi.spyOn(paymentsRepo, 'recordCashPayment').mockImplementation(
      async (saleId, saleNumber, amount, currency, key) => {
        paymentAttempt++;
        if (key) capturedKeys.push(key);
        if (paymentAttempt === 1) {
          throw new Error('Network error / timeout');
        }
        return {
          id: 'pay-mock-retry',
          saleId,
          saleNumber,
          amount,
          amountString: amount,
          currency,
          method: 'CASH',
          status: 'RECORDED',
          createdAt: new Date().toISOString(),
        };
      }
    );

    // Initial submission: Sale succeeds, first Payment fails
    await component.submitSale();

    expect(saleCount).toBe(1);
    expect(paymentAttempt).toBe(1);
    expect(component.saleState()).toBe('success');
    expect(component.paymentState()).toBe('error');
    expect(component.paymentErrorMessage()).toBe('Network error / timeout');
    expect(component.createdSaleContext()).not.toBeNull();

    // User clicks retry payment
    await component.retryPayment();

    expect(saleCount).toBe(1); // NO second sale created
    expect(paymentAttempt).toBe(2); // Payment called twice
    expect(component.paymentState()).toBe('success');
    expect(capturedKeys.length).toBe(2);
    expect(capturedKeys[0]).toBe(capturedKeys[1]); // Idempotency key attempt 1 == attempt 2
  });

  it('should record digital payment with RECORDED status and exact "Pago digital registrado" copy', async () => {
    component.amountInput.set('35.00');
    component.selectedMethod.set('PLIN');

    await component.submitSale();

    expect(component.saleState()).toBe('success');
    expect(component.paymentState()).toBe('success');
    expect(component.recordedPayment()).not.toBeNull();
    expect(component.recordedPayment()?.method).toBe('PLIN');
    expect(component.recordedPayment()?.status).toBe('RECORDED');

    // Invariant: Copy strictly says "Pago digital registrado" (NEVER "confirmado" or "fondos verificados")
    const successMsgs = recordedMessages.filter((m) => m.type === 'success').map((m) => m.msg);
    expect(successMsgs).toContain('Pago digital registrado');
    for (const msg of successMsgs) {
      expect(msg.toLowerCase()).not.toContain('confirmado');
      expect(msg.toLowerCase()).not.toContain('fondos verificados');
    }

    // Template transition to Step 2
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="evidence-attachment-step"]')).not.toBeNull();
    expect(el.textContent).toContain('Paso 2: Adjuntar comprobante');
    expect(el.textContent).toContain('Pago digital registrado');
  });

  it('should configure mobile-web camera and file inputs with correct capture and accept attributes', async () => {
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cameraInput = el.querySelector('[data-testid="camera-input"]') as HTMLInputElement;
    const fileInput = el.querySelector('[data-testid="file-input"]') as HTMLInputElement;

    expect(cameraInput).not.toBeNull();
    expect(cameraInput.getAttribute('capture')).toBe('environment');
    expect(cameraInput.getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');

    expect(fileInput).not.toBeNull();
    expect(fileInput.getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
  });

  it('should execute direct presigned upload and finalize evidence', async () => {
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();
    fixture.detectChanges();

    const uploadIntentSpy = vi.spyOn(paymentsRepo, 'requestUploadIntent');
    const uploadUrlSpy = vi.spyOn(paymentsRepo, 'uploadToPresignedUrl');
    const finalizeSpy = vi.spyOn(paymentsRepo, 'finalizeEvidence');

    const fakeFile = new File(['voucher-content'], 'voucher.jpg', { type: 'image/jpeg' });
    await component.processEvidenceUpload(fakeFile, 'CAMERA');

    expect(uploadIntentSpy).toHaveBeenCalled();
    expect(uploadUrlSpy).toHaveBeenCalled();
    expect(finalizeSpy).toHaveBeenCalled();

    expect(component.evidenceState()).toBe('uploaded');
    expect(component.uploadedEvidence()?.status).toBe('UPLOADED');
    expect(component.uploadedEvidence()?.capture_source).toBe('CAMERA');

    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Comprobante recibido');
    expect(el.querySelector('[data-testid="evidence-technical-details"]')).not.toBeNull();
  });

  it('should render app-ocr-result-card and post-upload tracking section when evidence is uploaded', async () => {
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();
    fixture.detectChanges();

    const fakeFile = new File(['voucher-content'], 'voucher.jpg', { type: 'image/jpeg' });
    await component.processEvidenceUpload(fakeFile, 'CAMERA');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="evidence-post-upload-flow"]')).not.toBeNull();
    expect(el.querySelector('app-ocr-result-card')).not.toBeNull();
  });

  it('should retry evidence finalization reusing exact same body (deepEqual) and same idempotency key', async () => {
    component.amountInput.set('25.00');
    component.selectedMethod.set('BANK_TRANSFER');

    await component.submitSale();
    fixture.detectChanges();

    let finalizeAttempts = 0;
    const capturedFinalizeKeys: (string | undefined)[] = [];
    const capturedFinalizeBodies: EvidenceFinalizeRequest[] = [];
    const origFinalize = paymentsRepo.finalizeEvidence.bind(paymentsRepo);
    vi.spyOn(paymentsRepo, 'finalizeEvidence').mockImplementation(async (pid, payload, key) => {
      finalizeAttempts++;
      capturedFinalizeKeys.push(key);
      capturedFinalizeBodies.push(payload);
      if (finalizeAttempts === 1) {
        throw new Error('Temporary 500 error on finalize');
      }
      return origFinalize(pid, payload, key);
    });

    const fakeFile = new File(['transfer-slip'], 'transfer.png', { type: 'image/png' });
    await component.processEvidenceUpload(fakeFile, 'FILE');

    expect(finalizeAttempts).toBe(1);
    expect(component.evidenceState()).toBe('error');
    expect(component.evidenceErrorMessage()).toBe('Temporary 500 error on finalize');

    // User clicks retry evidence
    await component.retryEvidence();

    expect(finalizeAttempts).toBe(2);
    expect(component.evidenceState()).toBe('uploaded');
    expect(capturedFinalizeKeys.length).toBe(2);
    // Requirement 2 mandatory tests:
    expect(capturedFinalizeKeys[0]).toBe(capturedFinalizeKeys[1]); // key intento 1 == key retry
    expect(capturedFinalizeBodies.length).toBe(2);
    expect(capturedFinalizeBodies[0]).toEqual(capturedFinalizeBodies[1]); // body intento 1 deepEqual body retry
    expect(capturedFinalizeBodies[0].captured_at).toBe(capturedFinalizeBodies[1].captured_at);
    expect(capturedFinalizeBodies[0].storage_key).toBe(capturedFinalizeBodies[1].storage_key);
  });

  it('should pass upload_fields when present to uploadToPresignedUrl', async () => {
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();
    fixture.detectChanges();

    const mockFields = { key: 'some-key', policy: 'test-policy' };
    vi.spyOn(paymentsRepo, 'requestUploadIntent').mockResolvedValue({
      storage_key: 'business/b1/payments/p1/staging/u1',
      upload_url: 'http://localhost:9000/payment-evidence',
      upload_fields: mockFields,
      expires_at: '2026-09-09T20:15:00Z',
    });
    const uploadSpy = vi.spyOn(paymentsRepo, 'uploadToPresignedUrl');

    const fakeFile = new File(['image-bytes'], 'test.png', { type: 'image/png' });
    await component.processEvidenceUpload(fakeFile, 'CAMERA');

    expect(uploadSpy).toHaveBeenCalledWith(
      'http://localhost:9000/payment-evidence',
      fakeFile,
      'image/png',
      mockFields,
      undefined
    );
  });

  it('should allow skipping evidence attachment and navigate to sales', async () => {
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();
    fixture.detectChanges();

    const routerSpy = vi.spyOn(component['router'], 'navigate');
    component.finishAndNavigate();

    expect(routerSpy).toHaveBeenCalledWith(['/sales']);
  });

  describe('Offline Behavior and Safe Gating (WEB-PWA-001)', () => {
    it('should disable confirm sale button and render offline notice when offline', () => {
      component.amountInput.set('25.00');
      connectivity.setMockOnline(false);
      fixture.detectChanges();

      const btn = fixture.nativeElement.querySelector('[data-testid="btn-confirm-sale"]') as HTMLButtonElement;
      expect(btn).not.toBeNull();
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toContain('Sin conexión');

      const notice = fixture.nativeElement.querySelector('[data-testid="form-offline-notice"]');
      expect(notice).not.toBeNull();
      expect(notice.textContent).toContain('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
    });

    it('should block submitSale when offline, issue warning, and strictly preserve form values in memory', async () => {
      component.amountInput.set('55.00');
      component.selectedMethod.set('PLIN');
      component.reference.set('REF-98765');
      component.customerNote.set('Cliente frecuente');

      connectivity.setMockOnline(false);
      const createSaleSpy = vi.spyOn(salesRepo, 'createSale');

      await component.submitSale();

      expect(createSaleSpy).not.toHaveBeenCalled();
      expect(recordedMessages.some((m) => m.type === 'warning' && m.msg.includes('Sin conexión'))).toBe(true);

      // Financial Invariant: Form data must NOT be cleared when offline
      expect(component.amountInput()).toBe('55.00');
      expect(component.selectedMethod()).toBe('PLIN');
      expect(component.reference()).toBe('REF-98765');
      expect(component.customerNote()).toBe('Cliente frecuente');
    });

    it('should prevent double submit regression when already submitting', async () => {
      component.amountInput.set('20.00');
      component.saleState.set('loading');

      const createSaleSpy = vi.spyOn(salesRepo, 'createSale');
      await component.submitSale();

      expect(createSaleSpy).not.toHaveBeenCalled();
    });

    it('should allow submitting previously entered form when network is restored', async () => {
      component.amountInput.set('75.00');
      component.selectedMethod.set('CASH');
      component.reference.set('Venta mostrador');

      // Attempt while offline
      connectivity.setMockOnline(false);
      await component.submitSale();
      expect(component.saleState()).toBe('idle');

      // Network restored
      connectivity.setMockOnline(true);
      fixture.detectChanges();

      const btn = fixture.nativeElement.querySelector('[data-testid="btn-confirm-sale"]') as HTMLButtonElement;
      expect(btn.disabled).toBe(false);

      await component.submitSale();
      expect(component.saleState()).toBe('success');
      expect(component.createdSaleContext()?.totalAmount).toBe('75.00');
    });

    it('should disable evidence buttons and show offline hint when offline during evidence upload', async () => {
      component.amountInput.set('25.00');
      component.selectedMethod.set('YAPE');
      await component.submitSale();
      fixture.detectChanges();

      connectivity.setMockOnline(false);
      fixture.detectChanges();

      const btnCamera = fixture.nativeElement.querySelector('[data-testid="btn-camera"]') as HTMLButtonElement;
      const btnFile = fixture.nativeElement.querySelector('[data-testid="btn-file"]') as HTMLButtonElement;
      expect(btnCamera.disabled).toBe(true);
      expect(btnFile.disabled).toBe(true);

      const hint = fixture.nativeElement.querySelector('[data-testid="evidence-offline-hint"]');
      expect(hint).not.toBeNull();
      expect(hint.textContent).toContain('Sin conexión. Vuelve a conectarte para subir comprobantes.');
    });

    it('should block processEvidenceUpload when offline without losing selected file', async () => {
      component.amountInput.set('25.00');
      component.selectedMethod.set('YAPE');
      await component.submitSale();
      fixture.detectChanges();

      connectivity.setMockOnline(false);
      const fakeFile = new File(['offline-img'], 'receipt.jpg', { type: 'image/jpeg' });
      await component.processEvidenceUpload(fakeFile, 'CAMERA');

      expect(component.evidenceState()).toBe('error');
      expect(component.evidenceErrorMessage()).toContain('Sin conexión');
      expect(component['selectedEvidenceFile']).toBe(fakeFile);
    });
  });
});
