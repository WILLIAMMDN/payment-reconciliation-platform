import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  ReconciliationRunRead,
  ShiftAnomaliesRead,
} from './reconciliation-http.models';

@Injectable({
  providedIn: 'root',
})
export class ReconciliationApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  /**
   * Run atomic shift reconciliation snapshot.
   * Requires Idempotency-Key per financial controls contract.
   */
  runReconciliation(
    shiftId: string,
    idempotencyKey: string
  ): Observable<ReconciliationRunRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}/reconciliation`;
    const headers = new HttpHeaders({
      'Idempotency-Key': idempotencyKey,
    });
    return this.http.post<ReconciliationRunRead>(url, {}, { headers });
  }

  /**
   * Fetch the latest completed reconciliation run for the shift.
   * Returns 404 reconciliation_not_found if no run has completed yet.
   */
  getLatestReconciliation(shiftId: string): Observable<ReconciliationRunRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}/reconciliation/latest`;
    return this.http.get<ReconciliationRunRead>(url);
  }

  /**
   * Fetch the anomalies detected during the latest completed reconciliation run.
   * Returns 404 reconciliation_not_found if no run has completed yet.
   */
  getShiftAnomalies(shiftId: string): Observable<ShiftAnomaliesRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}/anomalies`;
    return this.http.get<ShiftAnomaliesRead>(url);
  }
}
