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

  override async loadSales(): Promise<readonly Sale[]> {
    const list = await firstValueFrom(this.salesApi.listSales());
    const sales: Sale[] = list.map((read) => ({
      id: read.id,
      saleNumber: read.sale_number,
      totalAmount: read.total_amount,
      currency: read.currency,
      status: (read.status as 'RECORDED') ?? 'RECORDED',
      createdAt: read.created_at,
      occurredAt: read.occurred_at,
      branchId: read.branch_id,
      registerId: read.register_id,
      shiftId: read.shift_id,
      createdByUserId: read.created_by_user_id,
    }));
    this.store.sales.set(sales);
    return sales;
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
        status: (read.status as 'RECORDED') ?? 'RECORDED',
        createdAt: read.created_at,
        occurredAt: read.occurred_at,
        branchId: read.branch_id,
        registerId: read.register_id,
        shiftId: read.shift_id,
        createdByUserId: read.created_by_user_id,
        customerNote: existing?.customerNote,
        primaryPaymentMethod: existing?.primaryPaymentMethod ?? null,
        cashierName: existing?.cashierName ?? null,
        paymentIds: existing?.paymentIds ?? [],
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

    const branchId = this.shiftContext.activeBranchId() ?? this.shiftContext.activeRegister()?.branch_id;
    if (!branchId) {
      throw new Error('No hay una sede activa configurada para registrar la venta.');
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
          branch_id: branchId,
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
      cashierName: dto.cashierName ?? null,
      status: 'RECORDED',
      createdAt: saleRead.created_at,
      occurredAt: saleRead.occurred_at,
      branchId: saleRead.branch_id,
      registerId: saleRead.register_id,
      shiftId: saleRead.shift_id,
      createdByUserId: saleRead.created_by_user_id,
      customerNote: dto.customerNote,
    };

    // Prepend to local reactive list for display in session
    this.store.sales.update((prev) => [sale, ...prev]);

    return sale;
  }
}
