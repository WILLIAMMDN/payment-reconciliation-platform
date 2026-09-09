import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  CashMovementCreateRequest,
  CashMovementRead,
  CashMovementReversalRequest,
} from './cash-movements-http.models';

@Injectable({
  providedIn: 'root',
})
export class CashMovementsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  createCashMovement(
    payload: CashMovementCreateRequest,
    idempotencyKey: string
  ): Observable<CashMovementRead> {
    const url = `${this.config.apiBaseUrl}/cash-movements`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });

    return this.http.post<CashMovementRead>(url, payload, { headers });
  }

  reverseCashMovement(
    movementId: string,
    payload: CashMovementReversalRequest,
    idempotencyKey: string
  ): Observable<CashMovementRead> {
    const url = `${this.config.apiBaseUrl}/cash-movements/${movementId}/reverse`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });

    return this.http.post<CashMovementRead>(url, payload, { headers });
  }
}
