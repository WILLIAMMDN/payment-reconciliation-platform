import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ActiveBusinessState } from '../business/active-business-state.service';
import {
  DEFAULT_RESIDENT_TTL_MS,
  ResidentRead,
  ResidentReadOptions,
  ResidentResource,
} from '../cache/resident-resource';
import { SalesApiService } from '../../features/sales/data-access/sales-api.service';
import { PaymentsApiService } from '../../features/payments/data-access/payments-api.service';
import { SaleRead } from '../../features/sales/data-access/sales-http.models';
import { PaymentRead } from '../../features/payments/data-access/payments-http.models';

/**
 * Raw server lists backing both the sales and the payments views of a shift.
 * Sales need their payments (method, allocations) and payments need their sale
 * numbers, so both features always required the same two endpoints. Loading
 * them once, here, removes the duplicated round-trips the Dashboard used to
 * issue (GET /sales and GET /payments twice each per visit).
 */
export interface OperationalFeedSnapshot {
  readonly version: number;
  readonly sales: readonly SaleRead[];
  readonly payments: readonly PaymentRead[];
}

const EMPTY_SNAPSHOT: OperationalFeedSnapshot = {
  version: 0,
  sales: [],
  payments: [],
};

@Injectable({
  providedIn: 'root',
})
export class OperationalFeedService {
  private readonly salesApi = inject(SalesApiService);
  private readonly paymentsApi = inject(PaymentsApiService);
  private readonly businessState = inject(ActiveBusinessState);

  private readonly resource = new ResidentResource<OperationalFeedSnapshot>(
    DEFAULT_RESIDENT_TTL_MS
  );

  private snapshot: OperationalFeedSnapshot = EMPTY_SNAPSHOT;
  private nextVersion = 1;

  /** Business the resident snapshot belongs to. Never reused across tenants. */
  tenantKey(): string | null {
    return this.businessState.activeBusinessId();
  }

  /**
   * Last snapshot loaded from the server, without triggering any request.
   * INVARIANT: returns an empty snapshot unless it belongs to the active
   * business, so a stale tenant's lists can never be projected.
   */
  current(): OperationalFeedSnapshot {
    return this.hasResidentData() ? this.snapshot : EMPTY_SNAPSHOT;
  }

  hasResidentData(): boolean {
    return this.resource.hasResidentDataFor(this.tenantKey());
  }

  /** Stale-while-revalidate read shared by the sales and payments repositories. */
  read(options: ResidentReadOptions = {}): ResidentRead<OperationalFeedSnapshot> {
    const tenantKey = this.tenantKey();
    return this.resource.read(tenantKey, () => this.fetch(tenantKey), options);
  }

  /** Unconditional refresh that still joins an identical in-flight request. */
  load(): Promise<OperationalFeedSnapshot> {
    const tenantKey = this.tenantKey();
    return this.resource.load(tenantKey, () => this.fetch(tenantKey));
  }

  /** Resident lists stay renderable, next read revalidates in background. */
  markStale(): void {
    this.resource.markStale();
  }

  /** Resident lists are no longer trustworthy: next read is a cold load. */
  invalidate(): void {
    this.resource.invalidate();
    this.snapshot = EMPTY_SNAPSHOT;
  }

  private async fetch(tenantKey: string | null): Promise<OperationalFeedSnapshot> {
    const [sales, payments] = await Promise.all([
      firstValueFrom(this.salesApi.listSales()),
      firstValueFrom(this.paymentsApi.listPayments()),
    ]);

    // INVARIANT: never publish a response that arrived after a business switch.
    if (this.tenantKey() !== tenantKey) {
      return this.snapshot;
    }

    this.snapshot = { version: this.nextVersion++, sales, payments };
    return this.snapshot;
  }
}
