import { Signal } from '@angular/core';
import { CreateSaleDto, Sale } from '../domain/sale.model';

/**
 * Abstract repository port for Sales.
 * Pages and features depend on this contract.
 * PRODUCT-002 will substitute this with an HttpSalesRepository without modifying page code.
 */
export abstract class SalesRepository {
  abstract getSales(): Signal<readonly Sale[]>;
  abstract loadSales(): Promise<readonly Sale[]>;
  abstract getSaleById(saleId: string): Promise<Sale>;
  abstract createSale(dto: CreateSaleDto, idempotencyKey?: string): Promise<Sale>;
}
