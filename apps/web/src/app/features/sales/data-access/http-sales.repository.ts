import { Injectable, Signal, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { SalesRepository } from './sales.repository';
import { CreateSaleDto, Sale } from '../domain/sale.model';
import { SalesApiService } from './sales-api.service';
import { ShiftContextService } from '../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';
import { generateIdempotencyKey } from '../../../core/idempotency/idempotency';
import { isValidMoneyString } from '../../../shared/domain/money';

@Injectable({
  providedIn: 'root',
})
export class HttpSalesRepository extends SalesRepository {
  private readonly salesApi = inject(SalesApiService);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);

  override getSales(): Signal<readonly Sale[]> {
    return this.store.sales;
  }

  override async getSaleById(saleId: string): Promise<Sale> {
    const existing = this.store.sales().find((s) => s.id === saleId);
    try {
      const read = await firstValueFrom(this.salesApi.getSale(saleId));
      return {
        id: read.id,
        saleNumber: read.sale_number,
        totalAmount: read.total_amount,
        currency: read.currency,
        primaryPaymentMethod: existing?.primaryPaymentMethod ?? 'CASH',
        paymentIds: existing?.paymentIds ?? [],
        cashierName: existing?.cashierName ?? 'Cajero Principal',
        status: (read.status as 'RECORDED') ?? 'RECORDED',
        createdAt: read.created_at,
        customerNote: existing?.customerNote,
      };
    } catch (err: unknown) {
      if (existing) {
        return existing;
      }
      throw err;
    }
  }

  override async createSale(dto: CreateSaleDto, idempotencyKey?: string): Promise<Sale> {
    const shift = this.shiftContext.currentShift();
    if (!shift || shift.status !== 'OPEN') {
      throw new Error('El turno de caja no está abierto. Debes abrir caja primero.');
    }

    const key = idempotencyKey || generateIdempotencyKey();
    const saleNumber = dto.saleNumber || `VTA-${Date.now().toString().slice(-6)}`;
    const totalAmount = dto.totalAmount;
    if (!totalAmount || !isValidMoneyString(totalAmount)) {
      throw new Error('Monto total inválido para la venta.');
    }

    const saleRead = await firstValueFrom(
      this.salesApi.createSale(
        {
          branch_id: this.shiftContext.activeBranchId(),
          register_id: shift.register_id,
          shift_id: shift.id,
          sale_number: saleNumber,
          total_amount: totalAmount,
          currency: shift.currency,
        },
        key
      )
    );

    const sale: Sale = {
      id: saleRead.id,
      saleNumber: saleRead.sale_number,
      totalAmount: saleRead.total_amount,
      currency: saleRead.currency,
      primaryPaymentMethod: dto.paymentMethod,
      paymentIds: [],
      cashierName: dto.cashierName || 'Cajero Principal',
      status: 'RECORDED',
      createdAt: saleRead.created_at,
      customerNote: dto.customerNote,
    };

    // Prepend to local reactive list for display in session
    this.store.sales.update((prev) => [sale, ...prev]);

    return sale;
  }
}
