import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  ArrowRightOutline,
  BankOutline,
  CameraOutline,
  CheckCircleOutline,
  CheckOutline,
  CloseCircleOutline,
  CloseOutline,
  CreditCardOutline,
  DollarOutline,
  EditOutline,
  ExclamationCircleOutline,
  EyeOutline,
  FileSearchOutline,
  FileTextOutline,
  InfoCircleOutline,
  MobileOutline,
  PlusOutline,
  SyncOutline,
  UnlockOutline,
  UpOutline,
  UploadOutline,
  WalletOutline,
  WarningOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NewSalePageComponent } from './new-sale-page.component';
import { SalesRepository } from '../../data-access/sales.repository';
import { InMemorySalesRepository } from '../../data-access/in-memory-sales.repository';
import { PaymentsRepository } from '../../../payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../../payments/data-access/in-memory-payments.repository';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ShiftsApiService } from '../../../../core/shifts/shifts-api.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { APP_CONFIG, AppConfig } from '../../../../core/config/app-config.token';
import { FastReceiptOcrService } from '../../../payments/data-access/fast-receipt-ocr.service';

describe('Fast OCR Flow Integration (imagen -> mock receipt-ocr -> campos visibles)', () => {
  let component: NewSalePageComponent;
  let fixture: ComponentFixture<NewSalePageComponent>;
  let salesRepo: SalesRepository;
  let paymentsRepo: PaymentsRepository;
  let shiftContext: ShiftContextService;
  let connectivity: ConnectivityService;
  let fastOcrService: FastReceiptOcrService;

  const mockAppConfig: Partial<AppConfig> = {
    appName: 'QADRA',
    appVersion: '0.1.0',
    environment: 'development',
    apiBaseUrl: 'http://localhost:8000',
    supabaseUrl: 'https://test-supabase-edge.supabase.co',
    supabasePublishableKey: 'test-anon-key',
  };

  beforeEach(async () => {
    // Stub Image for fast canvas derivative in test environment
    vi.stubGlobal(
      'Image',
      class MockImage {
        naturalWidth = 1200;
        naturalHeight = 1600;
        onload: (() => void) | null = null;
        src = '';
        constructor() {
          setTimeout(() => this.onload?.(), 0);
        }
      }
    );

    // Mock global fetch for Supabase Edge Function receipt-ocr
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        if (typeof url === 'string' && url.includes('/functions/v1/receipt-ocr')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              requestId: 'req-fast-ocr-int',
              engine: 'ocr-space-2',
              parsedText: [
                '¡Pago exitoso!',
                'YAPE',
                'S/ 85.00',
                '14 set 2026 - 15:30',
                'Destino: TIENDA LA ESQUINA',
                'Número de operación: 99887766',
              ].join('\n'),
              words: [],
              processingMs: 380,
              providerExitCode: 1,
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      })
    );

    await TestBed.configureTestingModule({
      imports: [NewSalePageComponent],
      providers: [
        provideRouter([{ path: 'sales', component: NewSalePageComponent }]),
        provideNzIcons([
          ArrowLeftOutline,
          ArrowRightOutline,
          BankOutline,
          CameraOutline,
          CheckCircleOutline,
          CheckOutline,
          CloseCircleOutline,
          CloseOutline,
          CreditCardOutline,
          DollarOutline,
          EditOutline,
          ExclamationCircleOutline,
          EyeOutline,
          FileSearchOutline,
          FileTextOutline,
          InfoCircleOutline,
          MobileOutline,
          PlusOutline,
          SyncOutline,
          UnlockOutline,
          UpOutline,
          UploadOutline,
          WalletOutline,
          WarningOutline,
          WifiOutline,
        ]),
        { provide: APP_CONFIG, useValue: mockAppConfig },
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
            success: vi.fn(),
            error: vi.fn(),
            warning: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    salesRepo = TestBed.inject(SalesRepository);
    paymentsRepo = TestBed.inject(PaymentsRepository);
    shiftContext = TestBed.inject(ShiftContextService);
    connectivity = TestBed.inject(ConnectivityService);
    fastOcrService = TestBed.inject(FastReceiptOcrService);

    connectivity.setMockOnline(true);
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

  it('completes the fast flow: imagen -> mock receipt-ocr -> campos visibles immediately', async () => {
    // 1. Enter sale details and record digital payment
    component.amountInput.set('85.00');
    component.selectedMethod.set('YAPE');
    await component.submitSale();
    fixture.detectChanges();

    const payment = component.recordedPayment();
    expect(payment).toBeTruthy();
    const paymentId = payment!.id;

    // Spy on S3 upload (Path A) to confirm original evidence is preserved
    const uploadSpy = vi.spyOn(paymentsRepo, 'uploadToPresignedUrl');

    // 2. Select / capture receipt image (Path B triggers Fast OCR in parallel)
    const fakeImageFile = new File(['mock-image-bytes-original-evidence'], 'comprobante_yape.jpg', {
      type: 'image/jpeg',
    });

    // Execute evidence upload
    await component.processEvidenceUpload(fakeImageFile, 'CAMERA');
    fixture.detectChanges();

    // Verify immediate preview is present before waiting
    expect(component.previewUrl()).toBeTruthy();

    // Wait for Fast OCR async promise to settle
    for (let i = 0; i < 20; i++) {
      if (fastOcrService.getSession(paymentId)?.status === 'found') break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    fixture.detectChanges();

    // 3. Verify Fast OCR session state is 'found'
    const session = fastOcrService.getSession(paymentId);
    expect(session).toBeDefined();
    expect(session?.status).toBe('found');
    expect(session?.engineUsed).toBe('edge');
    expect(session?.result?.amount?.value).toBe('85.00');
    expect(session?.result?.operation_code?.value).toBe('99887766');
    expect(session?.result?.counterparty?.value).toBe('TIENDA LA ESQUINA');
    expect(session?.result?.payment_method?.value).toBe('YAPE');

    // 4. Verify fields are rendered visible in DOM within app-fast-ocr-card
    const rootEl = fixture.nativeElement as HTMLElement;
    const fastOcrCard = rootEl.querySelector('app-fast-ocr-card');
    expect(fastOcrCard).not.toBeNull();

    // Status title is "Datos encontrados"
    const statusTitle = rootEl.querySelector('[data-testid="fast-ocr-title"]');
    expect(statusTitle?.textContent).toContain('Datos encontrados');

    // Amount field is visible
    const amountEl = rootEl.querySelector('[data-testid="extracted-amount"]');
    expect(amountEl).not.toBeNull();
    expect(amountEl?.textContent).toContain('85.00');

    // Operation code field is visible
    const opCodeEl = rootEl.querySelector('[data-testid="extracted-operation-code"]');
    expect(opCodeEl).not.toBeNull();
    expect(opCodeEl?.textContent).toContain('99887766');

    // Counterparty field is visible
    const counterpartyEl = rootEl.querySelector('[data-testid="extracted-counterparty"]');
    expect(counterpartyEl).not.toBeNull();
    expect(counterpartyEl?.textContent).toContain('TIENDA LA ESQUINA');

    // Payment method field is visible
    const methodEl = rootEl.querySelector('[data-testid="extracted-method"]');
    expect(methodEl).not.toBeNull();
    expect(methodEl?.textContent).toContain('Yape');

    // 5. Invariant check: Original file uploaded to S3 was NOT replaced with derivative
    expect(uploadSpy).toHaveBeenCalledWith(
      expect.any(String),
      fakeImageFile, // Original File instance
      'image/jpeg',
      undefined,
      undefined
    );
  });
});
