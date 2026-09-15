import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import { Plan, SubscriptionOverview } from '../domain/subscription.model';

@Injectable({ providedIn: 'root' })
export class SubscriptionApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  /** Tenant scope is supplied by the business context interceptor. */
  getCurrent(): Observable<SubscriptionOverview> {
    return this.http.get<SubscriptionOverview>(`${this.config.apiBaseUrl}/subscription/current`);
  }

  /** Returns only real, visible and active catalog rows. */
  listVisiblePlans(): Observable<readonly Plan[]> {
    return this.http.get<readonly Plan[]>(`${this.config.apiBaseUrl}/subscription/plans`);
  }
}
