import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { HttpSalesRepository } from './http-sales.repository';
import { SalesApiService } from './sales-api.service';
import { PaymentsApiService } from '../../payments/data-access/payments-api.service';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { SaleRead } from './sales-http.models';
import { PaymentRead } from '../../payments/data-access/payments-http.models';

describe('HttpSalesRepository', () => {
  let repository: HttpSalesRepository;
  let salesApiMock: {
    getSale: ReturnType<typeof vi.fn>;
    listSales: ReturnType<typeof vi.fn>;
    createSale: ReturnType<typeof vi.fn>;
  };
  let paymentsApiMock: {
    listPayments: ReturnType<typeof vi.fn>;
  };
  let store: InMemorySessionStore;

  beforeEach(() => {
    salesApiMock = {
      getSale: vi.fn(),
      listSales: vi.fn(),
      createSale: vi.fn(),
    };

    paymentsApiMock = {
      listPayments: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        HttpSalesRepository,
        { provide: SalesApiService, useValue: salesApiMock },
        { provide: PaymentsApiService, useValue: paymentsApiMock },
        InMemorySessionStore,
        {
          provide: ShiftContextService,
          useValue: {
            currentShift: vi.fn(),
            activeBranchId: vi.fn(),
            activeRegister: vi.fn(),
          },
        },
      ],
    });

    repository = TestBed.inject(HttpSalesRepository);
    store = TestBed.inject(InMemorySessionStore);
  });

  describe('getSaleById (authoritative read, no silent fallback)', () => {
    it('returns authoritative sale when API succeeds', async () => {
      const mockSaleRead: SaleRead = {
        id: 'sale-123',
        business_id: 'biz-1',
        branch_id: 'branch-1',
        register_id: 'reg-1',
        shift_id: 'shift-1',
        sale_number: 'VTA-00123',
        total_amount: '120.00',
        currency: 'PEN',
        status: 'RECORDED',
        created_by_user_id: 'usr-1',
        occurred_at: '2026-09-09T10:00:00Z',
        created_at: '2026-09-09T10:00:00Z',
      };

      salesApiMock.getSale.mockReturnValue(of(mockSaleRead));

      const result = await repository.getSaleById('sale-123');

      expect(result.id).toBe('sale-123');
      expect(result.saleNumber).toBe('VTA-00123');
      expect(result.totalAmount).toBe('120.00');
    });

    it('propagates error and does NOT fallback to local existing sale when API fails', async () => {
      // Seed store with an existing sale
      store.sales.set([
        {
          id: 'sale-stale',
          saleNumber: 'VTA-OLD',
          totalAmount: '50.00',
          currency: 'PEN',
          status: 'RECORDED',
          createdAt: '2026-09-01T00:00:00Z',
        },
      ]);

      const networkError = new Error('Network timeout or 404 Not Found');
      salesApiMock.getSale.mockReturnValue(throwError(() => networkError));

      await expect(repository.getSaleById('sale-stale')).rejects.toThrow('Network timeout or 404 Not Found');
    });
  });

  describe('loadSales (cross-references payments for primaryPaymentMethod)', () => {
    it('populates primaryPaymentMethod and paymentIds by grouping payments on allocation.sale_id', async () => {
      const sales: SaleRead[] = [
        {
          id: 'sale-1',
          business_id: 'biz-1',
          branch_id: 'branch-1',
          register_id: 'reg-1',
          shift_id: 'shift-1',
          sale_number: 'VTA-001',
          total_amount: '40.00',
          currency: 'PEN',
          status: 'RECORDED',
          created_by_user_id: 'usr-1',
          occurred_at: '2026-09-09T10:00:00Z',
          created_at: '2026-09-09T10:00:00Z',
        },
        {
          id: 'sale-2',
          business_id: 'biz-1',
          branch_id: 'branch-1',
          register_id: 'reg-1',
          shift_id: 'shift-1',
          sale_number: 'VTA-002',
          total_amount: '60.00',
          currency: 'PEN',
          status: 'RECORDED',
          created_by_user_id: 'usr-1',
          occurred_at: '2026-09-09T10:10:00Z',
          created_at: '2026-09-09T10:10:00Z',
        },
      ];

      const payments: PaymentRead[] = [
        {
          id: 'pay-1',
          business_id: 'biz-1',
          shift_id: 'shift-1',
          created_by_user_id: 'usr-1',
          method: 'YAPE',
          amount: '40.00',
          currency: 'PEN',
          verification_status: 'RECORDED',
          occurred_at: '2026-09-09T10:00:00Z',
          created_at: '2026-09-09T10:00:00Z',
          duplicate_status: 'NONE',
          allocation: {
            payment_id: 'pay-1',
            sale_id: 'sale-1',
            allocated_amount: '40.00',
            currency: 'PEN',
          },
        },
      ];

      salesApiMock.listSales.mockReturnValue(of(sales));
      paymentsApiMock.listPayments.mockReturnValue(of(payments));

      const loadedSales = await repository.loadSales();

      expect(loadedSales.length).toBe(2);
      expect(loadedSales[0].id).toBe('sale-1');
      expect(loadedSales[0].primaryPaymentMethod).toBe('YAPE');
      expect(loadedSales[0].paymentIds).toEqual(['pay-1']);

      expect(loadedSales[1].id).toBe('sale-2');
      expect(loadedSales[1].primaryPaymentMethod).toBeNull();
      expect(loadedSales[1].paymentIds).toEqual([]);
    });

    it('propagates error when paymentsApi.listPayments fails and does not store un-enriched sales', async () => {
      const sales: SaleRead[] = [
        {
          id: 'sale-1',
          business_id: 'biz-1',
          branch_id: 'branch-1',
          register_id: 'reg-1',
          shift_id: 'shift-1',
          sale_number: 'VTA-001',
          total_amount: '40.00',
          currency: 'PEN',
          status: 'RECORDED',
          created_by_user_id: 'usr-1',
          occurred_at: '2026-09-09T10:00:00Z',
          created_at: '2026-09-09T10:00:00Z',
        },
      ];

      salesApiMock.listSales.mockReturnValue(of(sales));
      paymentsApiMock.listPayments.mockReturnValue(
        throwError(() => new Error('Auxiliary payments service failure'))
      );

      // Store initially has no sales
      store.sales.set([]);

      await expect(repository.loadSales()).rejects.toThrow('Auxiliary payments service failure');
      // Invariant: store was NOT populated with un-enriched sales that would corrupt method filtering
      expect(store.sales()).toEqual([]);
    });
  });
});
