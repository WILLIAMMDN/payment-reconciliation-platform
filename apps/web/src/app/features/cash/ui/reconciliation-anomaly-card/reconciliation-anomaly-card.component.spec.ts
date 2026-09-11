import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { signal } from '@angular/core';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowRightOutline,
  CreditCardOutline,
  ExclamationCircleOutline,
  FileSearchOutline,
  FileTextOutline,
  InfoCircleOutline,
  ShoppingCartOutline,
} from '@ant-design/icons-angular/icons';

import { ReconciliationAnomalyCardComponent } from './reconciliation-anomaly-card.component';
import { ReconciliationAnomalyRead } from '../../data-access/reconciliation-http.models';
import { ActiveBusinessState } from '../../../../core/business/active-business-state.service';
import { Permission } from '../../../../core/business/current-business.model';

describe('ReconciliationAnomalyCardComponent', () => {
  let fixture: ComponentFixture<ReconciliationAnomalyCardComponent>;
  let permissionsSignal: ReturnType<typeof signal<readonly Permission[]>>;

  beforeEach(async () => {
    permissionsSignal = signal<readonly Permission[]>(['view_shift', 'review_payment_evidence']);

    await TestBed.configureTestingModule({
      imports: [ReconciliationAnomalyCardComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowRightOutline,
          CreditCardOutline,
          ExclamationCircleOutline,
          FileSearchOutline,
          FileTextOutline,
          InfoCircleOutline,
          ShoppingCartOutline,
        ]),
        {
          provide: ActiveBusinessState,
          useValue: {
            permissions: permissionsSignal.asReadonly(),
            hasPermission: (perm: Permission) => permissionsSignal().includes(perm),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReconciliationAnomalyCardComponent);
  });

  it('renders SALE_WITHOUT_PAYMENT with safe title, amounts and link to /sales', () => {
    const anomaly: ReconciliationAnomalyRead = {
      id: 'anom-sale-1',
      type: 'SALE_WITHOUT_PAYMENT',
      status: 'OPEN',
      sale_id: 'sale-uuid-1',
      payment_id: null,
      related_payment_id: null,
      expected_amount: '80.0000',
      observed_amount: '50.0000',
      currency: 'PEN',
      details: { reason_code: 'NO_PAYMENT_ALLOCATION' },
      created_at: '2026-09-10T20:00:01Z',
    };

    fixture.componentRef.setInput('anomaly', anomaly);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.anomaly-title')?.textContent).toContain('Venta sin pago completo');
    expect(compiled.querySelector('.anomaly-explanation')?.textContent).toContain('venta registrada en caja');
    expect(compiled.querySelector('.amount-expected')?.textContent).toContain('S/ 80.00');
    expect(compiled.querySelector('.amount-observed')?.textContent).toContain('S/ 50.00');

    // Navigation link to /sales
    const salesLink = compiled.querySelector('a[href="/sales"]');
    expect(salesLink).toBeTruthy();
    expect(salesLink?.textContent).toContain('Ver ventas');
  });

  it('renders DECLARED_METHOD_MISMATCH with link to evidence review when user has permission', () => {
    const anomaly: ReconciliationAnomalyRead = {
      id: 'anom-method-1',
      type: 'DECLARED_METHOD_MISMATCH',
      status: 'OPEN',
      sale_id: null,
      payment_id: 'pay-uuid-1',
      related_payment_id: null,
      expected_amount: null,
      observed_amount: '40.0000',
      currency: 'PEN',
      details: {
        reason_code: 'DECLARED_CASH_DETECTED_YAPE',
        evidence_id: 'evi-uuid-1',
        detected_method_source: 'HUMAN_REVIEW',
        declared_method: 'CASH',
        detected_method: 'YAPE',
      },
      created_at: '2026-09-10T20:00:01Z',
    };

    fixture.componentRef.setInput('anomaly', anomaly);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.anomaly-title')?.textContent).toContain('El medio de pago no coincide');
    expect(compiled.querySelector('.meta-source')?.textContent).toContain('Revisión manual de comprobante');

    // Review evidence link
    const reviewLink = compiled.querySelector('a[href="/payments/pay-uuid-1/evidence/evi-uuid-1/review"]');
    expect(reviewLink).toBeTruthy();
    expect(reviewLink?.textContent).toContain('Revisar comprobante');

    // Does NOT render raw JSON or raw IDs
    expect(compiled.textContent).not.toContain('evi-uuid-1');
    expect(compiled.textContent).not.toContain('"reason_code"');
  });

  it('renders link to /payments when evidence review permission is absent', () => {
    permissionsSignal.set(['view_shift']); // No review_payment_evidence

    const anomaly: ReconciliationAnomalyRead = {
      id: 'anom-pay-1',
      type: 'PAYMENT_WITHOUT_SALE',
      status: 'OPEN',
      sale_id: null,
      payment_id: 'pay-uuid-2',
      related_payment_id: null,
      expected_amount: null,
      observed_amount: '25.0000',
      currency: 'PEN',
      details: { reason_code: 'PAYMENT_NOT_ALLOCATED' },
      created_at: '2026-09-10T20:00:01Z',
    };

    fixture.componentRef.setInput('anomaly', anomaly);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.anomaly-title')?.textContent).toContain('Pago sin venta asociada');

    // Falls back to /payments link
    const paymentsLink = compiled.querySelector('a[href="/payments"]');
    expect(paymentsLink).toBeTruthy();
    expect(paymentsLink?.textContent).toContain('Ver pagos');
  });

  // Test K in component: real backend PAYMENT_AMOUNT_MISMATCH shape
  it('renders real backend PAYMENT_AMOUNT_MISMATCH with Total de la venta and Total asignado', () => {
    const anomaly: ReconciliationAnomalyRead = {
      id: 'anom-backend-mismatch',
      type: 'PAYMENT_AMOUNT_MISMATCH',
      status: 'OPEN',
      sale_id: 'sale-uuid-99',
      payment_id: null,
      related_payment_id: null,
      expected_amount: '120.0000',
      observed_amount: '100.0000',
      currency: 'PEN',
      details: {
        reason_code: 'ALLOCATED_TOTAL_DIFFERS',
      },
      created_at: '2026-09-10T20:00:01Z',
    };

    fixture.componentRef.setInput('anomaly', anomaly);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.anomaly-title')?.textContent).toContain('Diferencia en el monto de la venta');
    expect(compiled.querySelector('.anomaly-explanation')?.textContent).toContain(
      'El total asignado a la venta no coincide con el total de la venta.'
    );
    expect(compiled.textContent).toContain('Total de la venta');
    expect(compiled.textContent).toContain('Total asignado');
    expect(compiled.textContent).not.toContain('Comprobante revisado');

    // Navigation link to /sales
    const salesLink = compiled.querySelector('a[href="/sales"]');
    expect(salesLink).toBeTruthy();
    expect(salesLink?.textContent).toContain('Ver ventas');

    // No evidence review link
    expect(compiled.querySelector('a[aria-label="Revisar comprobante digital asociado"]')).toBeNull();
  });
});
