import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  PlusOutline,
  SyncOutline,
  LockOutline,
  InfoCircleOutline,
  EyeOutline,
  UnorderedListOutline,
  CreditCardOutline,
  WalletOutline,
  DollarOutline,
  MobileOutline,
  BankOutline,
} from '@ant-design/icons-angular/icons';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { SaleDetailPageComponent } from './sale-detail-page.component';
import { SalesRepository } from '../../data-access/sales.repository';
import { SalesApiService } from '../../data-access/sales-api.service';
import { Sale } from '../../domain/sale.model';
import { PaymentRead } from '../../../payments/data-access/payments-http.models';

describe('SaleDetailPageComponent', () => {
  let component: SaleDetailPageComponent;
  let fixture: ComponentFixture<SaleDetailPageComponent>;
  let salesRepoMock: {
    getSaleById: ReturnType<typeof vi.fn>;
  };
  let salesApiMock: {
    listSalePayments: ReturnType<typeof vi.fn>;
  };

  const mockSale: Sale = {
    id: 'sale-uuid-456',
    saleNumber: 'VTA-789',
    totalAmount: '85.50',
    currency: 'PEN',
    status: 'RECORDED',
    createdAt: '2026-09-09T12:00:00Z',
    occurredAt: '2026-09-09T12:00:00Z',
    branchId: 'branch-1',
    registerId: 'reg-1',
    shiftId: 'shift-uuid-999',
    createdByUserId: 'user-uuid-111',
  };

  const mockPayment: PaymentRead = {
    id: 'pay-uuid-1',
    business_id: 'biz-1',
    shift_id: 'shift-uuid-999',
    created_by_user_id: 'user-uuid-111',
    method: 'YAPE',
    amount: '85.50',
    currency: 'PEN',
    verification_status: 'RECORDED',
    occurred_at: '2026-09-09T12:00:00Z',
    created_at: '2026-09-09T12:00:00Z',
    duplicate_status: 'NONE',
    allocation: {
      payment_id: 'pay-uuid-1',
      sale_id: 'sale-uuid-456',
      allocated_amount: '85.50',
      currency: 'PEN',
    },
  };

  beforeEach(async () => {
    salesRepoMock = {
      getSaleById: vi.fn().mockResolvedValue(mockSale),
    };

    salesApiMock = {
      listSalePayments: vi.fn().mockReturnValue(of([mockPayment])),
    };

    await TestBed.configureTestingModule({
      imports: [SaleDetailPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          PlusOutline,
          SyncOutline,
          LockOutline,
          InfoCircleOutline,
          EyeOutline,
          UnorderedListOutline,
          CreditCardOutline,
          WalletOutline,
          DollarOutline,
          MobileOutline,
          BankOutline,
        ]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => (key === 'saleId' ? 'sale-uuid-456' : null),
              },
            },
          },
        },
        { provide: SalesRepository, useValue: salesRepoMock },
        { provide: SalesApiService, useValue: salesApiMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SaleDetailPageComponent);
    component = fixture.componentInstance;
  });

  it('renders sale details and associated payments on happy path', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Venta #VTA-789');
    expect(el.textContent).toContain('85.50');
    expect(salesApiMock.listSalePayments).toHaveBeenCalledWith('sale-uuid-456');
    expect(el.querySelectorAll('table.simple-table tbody tr').length).toBe(1);
  });

  it('displays error banner with READ-only retry when listSalePayments fails (does NOT say "No se registran cobros...")', async () => {
    salesApiMock.listSalePayments.mockReturnValue(throwError(() => new Error('Server error on payments')));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Venta #VTA-789');
    // Crucial: Must NOT state that there are no payments!
    expect(el.textContent).not.toContain('No se registran cobros vinculados');

    // Must display the payments error banner and retry button
    const errorBanner = el.querySelector('[data-testid="payments-error-banner"]');
    expect(errorBanner).toBeTruthy();
    expect(errorBanner?.textContent).toContain('No pudimos consultar los cobros vinculados');

    // Test retry
    salesApiMock.listSalePayments.mockReturnValue(of([mockPayment]));
    component.retryPayments();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.paymentsState()).toBe('loaded');
    expect(el.querySelector('[data-testid="payments-error-banner"]')).toBeFalsy();
    expect(el.querySelectorAll('table.simple-table tbody tr').length).toBe(1);
  });

  it('displays "—" for unknown operator and never "Usuario <uuid>"', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Usuario user-uuid-111');
    expect(el.textContent).not.toContain('Usuario user-u');
    expect(el.textContent).toContain('—');
  });

  it('does NOT render technical UUIDs (sale ID, shift ID) in the normal merchant view', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Identificador (ID)');
    expect(el.textContent).not.toContain('sale-uuid-456');
    expect(el.textContent).not.toContain('shift-uuid-999');
  });
});
