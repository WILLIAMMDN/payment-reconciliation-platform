import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowRightOutline,
  CameraOutline,
  CheckCircleOutline,
  CheckOutline,
  EditOutline,
  ExclamationCircleOutline,
  InfoCircleOutline,
  SyncOutline,
  WarningOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CaptureResultCardComponent } from './capture-result-card.component';
import { ActiveCaptureSession } from '../../data-access/capture-orchestrator.service';

describe('CaptureResultCardComponent', () => {
  let component: CaptureResultCardComponent;
  let fixture: ComponentFixture<CaptureResultCardComponent>;

  const createMockSession = (overrides?: Partial<ActiveCaptureSession>): ActiveCaptureSession => ({
    clientCaptureId: 'cap-card-1',
    businessId: 'biz-1',
    entryContext: { type: 'STANDALONE' },
    capturedAt: new Date().toISOString(),
    previewUrl: 'blob:http://localhost/mock-preview',
    originalFile: new Blob(['bytes'], { type: 'image/jpeg' }),
    mimeType: 'image/jpeg',
    sizeBytes: 100,
    stage: 'WAITING_CONFIRMATION',
    ocrStatus: 'found',
    operatorConfirmed: false,
    amount: '45.00',
    currency: 'PEN',
    method: 'YAPE',
    operationCode: '12345678',
    recipient: 'BODEGA TEST',
    error: null,
    ...overrides,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CaptureResultCardComponent],
      providers: [
        provideNzIcons([
          ArrowRightOutline,
          CameraOutline,
          CheckCircleOutline,
          CheckOutline,
          EditOutline,
          ExclamationCircleOutline,
          InfoCircleOutline,
          SyncOutline,
          WarningOutline,
          WifiOutline,
        ]),
      ],
    }).compileComponents();
  });

  const renderComponent = (session: ActiveCaptureSession, isOnline = true): HTMLElement => {
    fixture = TestBed.createComponent(CaptureResultCardComponent);
    component = fixture.componentInstance;
    component.session = session;
    component.isOnline = isOnline;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('15. Reactive form: picks up late OCR result when user has NOT manually edited', () => {
    // Starts with OCR reading and empty fields
    const initialSession = createMockSession({
      amount: null,
      method: null,
      ocrStatus: 'reading',
      stage: 'LOCAL_CAPTURED',
    });
    renderComponent(initialSession);

    expect(component.editAmount()).toBe('');
    expect(component.editMethod()).toBe('');

    // Late OCR completes with amount 80.00 and method PLIN
    const updatedSession = createMockSession({
      amount: '80.00',
      method: 'PLIN',
      ocrStatus: 'found',
      stage: 'WAITING_CONFIRMATION',
    });
    component.session = updatedSession;
    component.ngOnChanges({
      session: new SimpleChange(initialSession, updatedSession, false),
    });
    fixture.detectChanges();

    // Form inputs picked up late OCR values automatically
    expect(component.editAmount()).toBe('80.00');
    expect(component.editMethod()).toBe('PLIN');
  });

  it('16. Reactive form: manual user edit is NEVER overwritten by late OCR result', () => {
    const initialSession = createMockSession({
      amount: null,
      method: null,
      ocrStatus: 'reading',
      stage: 'LOCAL_CAPTURED',
    });
    renderComponent(initialSession);

    // User types manual amount '50.00' and selects method 'YAPE'
    component.onAmountChange('50.00');
    component.onMethodChange('YAPE');
    expect(component.amountManuallyEdited()).toBe(true);
    expect(component.methodManuallyEdited()).toBe(true);

    // Late OCR arrives with a different amount '35.00' and method 'PLIN'
    const lateOcrSession = createMockSession({
      amount: '35.00',
      method: 'PLIN',
      ocrStatus: 'found',
      stage: 'WAITING_CONFIRMATION',
    });
    component.session = lateOcrSession;
    component.ngOnChanges({
      session: new SimpleChange(initialSession, lateOcrSession, false),
    });
    fixture.detectChanges();

    // User's manual values must be preserved!
    expect(component.editAmount()).toBe('50.00');
    expect(component.editMethod()).toBe('YAPE');
  });

  it('COPY UX: Displays exact state copies according to lifecycle', () => {
    // 1. Reading OCR
    let el = renderComponent(createMockSession({ ocrStatus: 'reading', stage: 'LOCAL_CAPTURED' }));
    expect(el.textContent).toContain('Comprobante guardado localmente · Analizando');

    // 2. OCR completed, waiting confirmation
    el = renderComponent(createMockSession({ ocrStatus: 'found', stage: 'WAITING_CONFIRMATION', operatorConfirmed: false }));
    expect(el.textContent).toContain('Revisa los datos antes de registrar el cobro');

    // 3. Confirmed but offline
    el = renderComponent(createMockSession({ stage: 'PENDING_PAYMENT_CREATION', operatorConfirmed: true }), false);
    expect(el.textContent).toContain('Datos confirmados · Pendiente de sincronización');

    // 4. Confirmed, online and syncing
    el = renderComponent(createMockSession({ stage: 'PENDING_UPLOAD', operatorConfirmed: true }), true);
    expect(el.textContent).toContain('Registrando cobro y sincronizando evidencia…');

    // 5. Synced
    el = renderComponent(createMockSession({ stage: 'SYNCED', operatorConfirmed: true }), true);
    expect(el.textContent).toContain('Cobro registrado · Evidencia sincronizada');

    // 6. Error
    el = renderComponent(createMockSession({ stage: 'FAILED', error: 'Fallo de red', operatorConfirmed: true }), true);
    expect(el.textContent).toContain('El comprobante sigue guardado de forma segura en este dispositivo');
  });

  it('Invariant note is present across views', () => {
    const el = renderComponent(createMockSession());
    expect(el.textContent).toContain(
      'Comprobante registrado. Los fondos no se consideran confirmados por el banco sin conciliación autorizada.'
    );
  });

  it('Validation: Disables confirm button when amount is missing, 0, or method is absent', () => {
    // Missing method
    renderComponent(createMockSession({ method: null }));
    expect(component.canConfirm()).toBe(false);

    // Missing amount
    renderComponent(createMockSession({ amount: null }));
    expect(component.canConfirm()).toBe(false);

    // Amount 0
    renderComponent(createMockSession({ amount: '0.00' }));
    expect(component.canConfirm()).toBe(false);

    // Valid amount and method
    renderComponent(createMockSession({ amount: '45.00', method: 'YAPE' }));
    expect(component.canConfirm()).toBe(true);
  });

  it('Confirm button emits confirm event with valid data', () => {
    renderComponent(createMockSession({ amount: '45.00', method: 'YAPE' }));
    const confirmSpy = vi.spyOn(component.confirm, 'emit');

    component.confirmCapture();
    expect(confirmSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '45.00',
        method: 'YAPE',
        operationCode: '12345678',
        recipient: 'BODEGA TEST',
      })
    );
  });

  it('Post-sync immutability: When SYNCED, does NOT render edit button and forbids edit toggle', () => {
    const el = renderComponent(createMockSession({ stage: 'SYNCED', operatorConfirmed: true }));

    // Edit button must NOT exist
    expect(el.querySelector('[data-testid="btn-edit-link"]')).toBeNull();
    expect(el.querySelector('[data-testid="btn-open-edit"]')).toBeNull();

    // Calling toggleEdit directly does nothing
    component.toggleEdit();
    expect(component.isEditing()).toBe(false);
  });
});
