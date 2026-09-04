import { Injectable, Signal, inject } from '@angular/core';
import { SalesRepository } from './sales.repository';
import { CreateSaleDto, Sale } from '../domain/sale.model';
import { InMemorySessionStore } from '../../../core/session/in-memory-session.store';

@Injectable({
  providedIn: 'root',
})
export class InMemorySalesRepository extends SalesRepository {
  private readonly store = inject(InMemorySessionStore);

  override getSales(): Signal<readonly Sale[]> {
    return this.store.sales;
  }

  override createSale(dto: CreateSaleDto): Promise<Sale> {
    return this.store.createSale(dto);
  }
}
