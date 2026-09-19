import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import { PaymentRead } from '../../payments/data-access/payments-http.models';
import {
  ExternalLocationMappingCreate,
  ExternalLocationMappingRead,
  ExternalSaleImport,
  ExternalSalePaymentCreate,
  ExternalSaleRead,
  ExternalSystemCreate,
  ExternalSystemRead,
} from '../domain/external-pos.models';

@Injectable({ providedIn: 'root' })
export class ExternalPosApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  listSystems(): Observable<readonly ExternalSystemRead[]> {
    return this.http.get<readonly ExternalSystemRead[]>(`${this.config.apiBaseUrl}/external-pos/systems`);
  }

  createSystem(payload: ExternalSystemCreate): Observable<ExternalSystemRead> {
    return this.http.post<ExternalSystemRead>(`${this.config.apiBaseUrl}/external-pos/systems`, payload);
  }

  listMappings(systemId: string): Observable<readonly ExternalLocationMappingRead[]> {
    return this.http.get<readonly ExternalLocationMappingRead[]>(
      `${this.config.apiBaseUrl}/external-pos/systems/${systemId}/mappings`,
    );
  }

  createMapping(
    systemId: string,
    payload: ExternalLocationMappingCreate,
  ): Observable<ExternalLocationMappingRead> {
    return this.http.post<ExternalLocationMappingRead>(
      `${this.config.apiBaseUrl}/external-pos/systems/${systemId}/mappings`,
      payload,
    );
  }

  listSales(limit = 100, offset = 0): Observable<readonly ExternalSaleRead[]> {
    return this.http.get<readonly ExternalSaleRead[]>(
      `${this.config.apiBaseUrl}/external-pos/sales?limit=${limit}&offset=${offset}`,
    );
  }

  importSale(
    systemId: string,
    payload: ExternalSaleImport,
    idempotencyKey: string,
  ): Observable<ExternalSaleRead> {
    const headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    return this.http.post<ExternalSaleRead>(
      `${this.config.apiBaseUrl}/external-pos/systems/${systemId}/sales`,
      payload,
      { headers },
    );
  }

  recordPayment(
    saleId: string,
    payload: ExternalSalePaymentCreate,
    idempotencyKey: string,
  ): Observable<PaymentRead> {
    const headers = new HttpHeaders({ 'Idempotency-Key': idempotencyKey });
    return this.http.post<PaymentRead>(
      `${this.config.apiBaseUrl}/external-pos/sales/${saleId}/payments`,
      payload,
      { headers },
    );
  }
}
