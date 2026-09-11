import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import { SaleCreateRequest, SaleRead } from './sales-http.models';
import { PaymentRead } from '../../payments/data-access/payments-http.models';

@Injectable({
  providedIn: 'root',
})
export class SalesApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  createSale(payload: SaleCreateRequest, idempotencyKey: string): Observable<SaleRead> {
    const url = `${this.config.apiBaseUrl}/sales`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });

    return this.http.post<SaleRead>(url, payload, { headers });
  }

  getSale(saleId: string): Observable<SaleRead> {
    const url = `${this.config.apiBaseUrl}/sales/${saleId}`;
    return this.http.get<SaleRead>(url);
  }

  listSales(limit = 100, offset = 0): Observable<readonly SaleRead[]> {
    const url = `${this.config.apiBaseUrl}/sales?limit=${limit}&offset=${offset}`;
    return this.http.get<readonly SaleRead[]>(url);
  }

  listSalePayments(saleId: string): Observable<readonly PaymentRead[]> {
    const url = `${this.config.apiBaseUrl}/sales/${saleId}/payments`;
    return this.http.get<readonly PaymentRead[]>(url);
  }
}
