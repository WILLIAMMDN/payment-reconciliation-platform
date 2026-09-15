import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { SubscriptionOverview } from '../domain/subscription.model';
import { SubscriptionCapabilitiesService } from './subscription-capabilities.service';
import { SubscriptionStore } from './subscription.store';

describe('SubscriptionCapabilitiesService', () => {
  const overview = signal<SubscriptionOverview | null>(null);

  beforeEach(() => {
    overview.set({
      business_id: 'business-a',
      subscription: null,
      capabilities: [
        {
          key: 'feature.enabled',
          display_name: 'Feature enabled',
          description: null,
          value_type: 'BOOLEAN',
          enabled: true,
          boolean_value: true,
          limit: null,
          usage: null,
          is_visible: true,
          sort_order: 0,
        },
        {
          key: 'records.limit',
          display_name: 'Records limit',
          description: null,
          value_type: 'LIMIT',
          enabled: true,
          boolean_value: null,
          limit: 20,
          usage: 4,
          is_visible: true,
          sort_order: 1,
        },
      ],
      billing_management_configured: false,
    });
    TestBed.configureTestingModule({
      providers: [
        SubscriptionCapabilitiesService,
        { provide: SubscriptionStore, useValue: { overview } },
      ],
    });
  });

  it('answers semantic capability questions without inspecting plan codes', () => {
    const resolver = TestBed.inject(SubscriptionCapabilitiesService);

    expect(resolver.hasEntitlement('feature.enabled')).toBe(true);
    expect(resolver.isFeatureAvailable('feature.enabled')).toBe(true);
    expect(resolver.limitFor('records.limit')).toBe(20);
    expect(resolver.usageFor('records.limit')).toBe(4);
    expect(resolver.isFeatureAvailable('unknown.feature')).toBe(false);
  });
});
