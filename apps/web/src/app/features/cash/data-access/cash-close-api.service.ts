import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  CashCloseRead,
  CashCloseRequest,
  CashPositionRead,
} from './cash-close-http.models';

@Injectable({
  providedIn: 'root',
})
export class CashCloseApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  getCashPosition(shiftId: string): Observable<CashPositionRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}/cash-position`;
    return this.http.get<CashPositionRead>(url);
  }

  closeShift(
    shiftId: string,
    payload: CashCloseRequest,
    idempotencyKey: string
  ): Observable<CashCloseRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}/close`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });
    return this.http.post<CashCloseRead>(url, payload, { headers });
  }

  getCashClose(shiftId: string): Observable<CashCloseRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}/cash-close`;
    return this.http.get<CashCloseRead>(url);
  }
}
