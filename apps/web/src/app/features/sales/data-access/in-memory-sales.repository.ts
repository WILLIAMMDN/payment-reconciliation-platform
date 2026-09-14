import { Injectable, Signal, inject } from '@angular/core';
import { ResidentRead } from '../../../core/cache/resident-resource';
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

  override ensureSalesLoaded(): ResidentRead<readonly Sale[]> {
    // Seeded in memory: always resident, never a network read.
    return {
      freshness: 'fresh',
      servedFromCache: true,
      revalidating: false,
      settled: Promise.resolve(null),
    };
  }

  override async loadSales(): Promise<readonly Sale[]> {
    return this.store.sales();
  }

  override async getSaleById(saleId: string): Promise<Sale> {
    const found = this.store.sales().find((s) => s.id === saleId);
    if (!found) {
      throw new Error(`Venta no encontrada: ${saleId}`);
    }
    return found;
  }

  override createSale(dto: CreateSaleDto): Promise<Sale> {
    return this.store.createSale(dto);
  }
}
