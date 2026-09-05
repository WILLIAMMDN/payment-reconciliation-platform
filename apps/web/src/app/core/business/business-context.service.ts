import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import { CurrentBusiness, CurrentBusinessResponse } from './current-business.model';

@Injectable({
  providedIn: 'root',
})
export class BusinessContextService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  getCurrentBusiness(): Observable<CurrentBusiness> {
    const url = `${this.config.apiBaseUrl}/businesses/current`;
    return this.http.get<CurrentBusinessResponse>(url).pipe(
      map((res) => ({
        id: res.id,
        name: res.name,
        currency: res.currency,
        timezone: res.timezone,
        createdAt: res.created_at,
        updatedAt: res.updated_at,
      }))
    );
  }
}
