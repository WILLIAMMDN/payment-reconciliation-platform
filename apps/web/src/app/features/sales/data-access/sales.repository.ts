import { Signal } from '@angular/core';
import { ResidentRead, ResidentReadOptions } from '../../../core/cache/resident-resource';
import { CreateSaleDto, Sale } from '../domain/sale.model';

/**
 * Abstract repository port for Sales.
 * Pages and features depend on this contract.
 */
export abstract class SalesRepository {
  abstract getSales(): Signal<readonly Sale[]>;

  /**
   * Stale-while-revalidate read. Resident sales for the active business are
   * rendered immediately; the server is consulted only when the resident copy
   * is missing or stale. Pages use `servedFromCache` to decide whether a
   * full-page loading state is warranted at all.
   */
  abstract ensureSalesLoaded(options?: ResidentReadOptions): ResidentRead<readonly Sale[]>;

  /** Unconditional refresh from the server (explicit user action). */
  abstract loadSales(): Promise<readonly Sale[]>;

  abstract getSaleById(saleId: string): Promise<Sale>;
  abstract createSale(dto: CreateSaleDto, idempotencyKey?: string): Promise<Sale>;
}
