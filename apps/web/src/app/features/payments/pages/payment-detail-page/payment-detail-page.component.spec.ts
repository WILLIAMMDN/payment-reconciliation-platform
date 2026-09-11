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
});
