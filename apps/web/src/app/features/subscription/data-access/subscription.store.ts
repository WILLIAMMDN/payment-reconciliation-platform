import { Injectable, effect, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';

import { BusinessContextService } from '../../../core/business/business-context.service';
import { getApiErrorMessage } from '../../../core/errors/api-error-mapper';
import { SubscriptionOverview, SubscriptionViewState } from '../domain/subscription.model';
import { SubscriptionApiService } from './subscription-api.service';

@Injectable({ providedIn: 'root' })
export class SubscriptionStore {
  private readonly api = inject(SubscriptionApiService);
  private readonly businessContext = inject(BusinessContextService);
  private activeRequest: Subscription | null = null;
  private requestVersion = 0;

  readonly state = signal<SubscriptionViewState>('loading');
  readonly overview = signal<SubscriptionOverview | null>(null);
  readonly errorMessage = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.loadForBusiness(this.businessContext.activeBusinessId());
    });
  }

  reload(): void {
    this.loadForBusiness(this.businessContext.activeBusinessId());
  }

  private loadForBusiness(businessId: string | null): void {
    this.activeRequest?.unsubscribe();
    this.activeRequest = null;
    const version = ++this.requestVersion;
    this.overview.set(null);
    this.errorMessage.set(null);

    if (!businessId) {
      this.state.set('empty');
      return;
    }

    this.state.set('loading');
    this.activeRequest = this.api.getCurrent().subscribe({
      next: (overview) => {
        if (
          version !== this.requestVersion ||
          this.businessContext.activeBusinessId() !== businessId
        ) {
          return;
        }
        if (overview.business_id !== businessId) {
          this.overview.set(null);
          this.errorMessage.set(
            'La respuesta no corresponde al negocio activo. Vuelve a intentarlo.',
          );
          this.state.set('error');
          return;
        }
        this.overview.set(overview);
        this.state.set(overview.subscription ? 'ready' : 'empty');
      },
      error: (error: unknown) => {
        if (version !== this.requestVersion) {
          return;
        }
        this.overview.set(null);
        this.errorMessage.set(
          getApiErrorMessage(error, 'No pudimos cargar el plan de este negocio.'),
        );
        this.state.set('error');
      },
    });
  }
}
