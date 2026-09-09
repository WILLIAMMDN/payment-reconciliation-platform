import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import { SaleCreateRequest, SaleRead } from './sales-http.models';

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
}
