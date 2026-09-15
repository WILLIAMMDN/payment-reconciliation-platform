import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';

import { BusinessContextService } from '../../../core/business/business-context.service';
import { SubscriptionOverview } from '../domain/subscription.model';
import { SubscriptionApiService } from './subscription-api.service';
import { SubscriptionStore } from './subscription.store';

function overviewFor(businessId: string, planCode: string): SubscriptionOverview {
  return {
    business_id: businessId,
    subscription: {
      id: `subscription-${businessId}`,
      status: 'ACTIVE',
      plan: {
        id: `plan-${planCode}`,
        code: planCode,
        display_name: `Plan ${planCode}`,
        description: null,
        is_active: true,
        is_visible: true,
        sort_order: 0,
        entitlements: [],
      },
      created_at: '2026-09-14T00:00:00Z',
      updated_at: '2026-09-14T00:00:00Z',
    },
    capabilities: [],
    billing_management_configured: false,
  };
}

describe('SubscriptionStore', () => {
  const activeBusinessId = signal<string | null>('business-a');
  const getCurrent = vi.fn();

  beforeEach(() => {
    activeBusinessId.set('business-a');
    getCurrent.mockReset();
    TestBed.configureTestingModule({
      providers: [
        SubscriptionStore,
        { provide: BusinessContextService, useValue: { activeBusinessId } },
        { provide: SubscriptionApiService, useValue: { getCurrent } },
      ],
    });
  });

  it('loads the current business plan and exposes ready state', () => {
    getCurrent.mockReturnValue(of(overviewFor('business-a', 'PLAN_A')));
    const store = TestBed.inject(SubscriptionStore);
    TestBed.flushEffects();

    expect(store.state()).toBe('ready');
    expect(store.overview()?.subscription?.plan.code).toBe('PLAN_A');
  });

  it('maps request failure and missing subscription to distinct states', () => {
    getCurrent.mockReturnValueOnce(throwError(() => new Error('network')));
    const store = TestBed.inject(SubscriptionStore);
    TestBed.flushEffects();
    expect(store.state()).toBe('error');

    getCurrent.mockReturnValueOnce(
      of({
        business_id: 'business-a',
        subscription: null,
        capabilities: [],
        billing_management_configured: false,
      } satisfies SubscriptionOverview),
    );
    store.reload();
    expect(store.state()).toBe('empty');
  });

  it('reloads on business context change and ignores the previous tenant response', () => {
    const delayedBusinessA = new Subject<SubscriptionOverview>();
    getCurrent
      .mockReturnValueOnce(delayedBusinessA)
      .mockReturnValueOnce(of(overviewFor('business-b', 'PLAN_B')));
    const store = TestBed.inject(SubscriptionStore);
    TestBed.flushEffects();

    activeBusinessId.set('business-b');
    TestBed.flushEffects();

    expect(getCurrent).toHaveBeenCalledTimes(2);
    expect(store.overview()?.business_id).toBe('business-b');
    expect(store.overview()?.subscription?.plan.code).toBe('PLAN_B');

    delayedBusinessA.next(overviewFor('business-a', 'PLAN_A'));
    delayedBusinessA.complete();
    expect(store.overview()?.business_id).toBe('business-b');
  });
});
