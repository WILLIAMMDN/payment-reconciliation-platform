import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import { CashPaymentCreateRequest, CashPaymentRead } from './payments-http.models';

@Injectable({
  providedIn: 'root',
})
export class PaymentsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  recordCashPayment(
    payload: CashPaymentCreateRequest,
    idempotencyKey: string
  ): Observable<CashPaymentRead> {
    const url = `${this.config.apiBaseUrl}/payments`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });

    return this.http.post<CashPaymentRead>(url, payload, { headers });
  }
}
