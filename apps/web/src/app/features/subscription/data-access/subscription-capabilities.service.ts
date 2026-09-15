import { Injectable, inject } from '@angular/core';

import { SubscriptionStore } from './subscription.store';

/**
 * Public semantic capability resolver for feature modules.
 * RBAC must be checked before this service; entitlements never authorize tenant access.
 */
@Injectable({ providedIn: 'root' })
export class SubscriptionCapabilitiesService {
  private readonly store = inject(SubscriptionStore);

  hasEntitlement(key: string): boolean {
    return this.store.overview()?.capabilities.some((item) => item.key === key) ?? false;
  }

  limitFor(key: string): number | null {
    return this.find(key)?.limit ?? null;
  }

  usageFor(key: string): number | null {
    return this.find(key)?.usage ?? null;
  }

  isFeatureAvailable(key: string): boolean {
    return this.find(key)?.enabled ?? false;
  }

  private find(key: string) {
    return this.store.overview()?.capabilities.find((item) => item.key === key);
  }
}
