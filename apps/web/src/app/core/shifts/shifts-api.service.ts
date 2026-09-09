import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import { OpenShiftRequest, ShiftRead } from './shifts-http.models';

@Injectable({
  providedIn: 'root',
})
export class ShiftsApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  getCurrentShift(registerId: string): Observable<ShiftRead> {
    const url = `${this.config.apiBaseUrl}/shifts/current?register_id=${registerId}`;
    return this.http.get<ShiftRead>(url);
  }

  getShift(shiftId: string): Observable<ShiftRead> {
    const url = `${this.config.apiBaseUrl}/shifts/${shiftId}`;
    return this.http.get<ShiftRead>(url);
  }

  openShift(payload: OpenShiftRequest): Observable<ShiftRead> {
    const url = `${this.config.apiBaseUrl}/shifts/open`;
    return this.http.post<ShiftRead>(url, payload);
  }
}
