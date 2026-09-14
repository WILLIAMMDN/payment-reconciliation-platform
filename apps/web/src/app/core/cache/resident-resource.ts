/**
 * Tenant-scoped stale-while-revalidate bookkeeping for resident (in-memory) data.
 *
 * The resource never stores the value itself: the value keeps living in the
 * signal that already owns it (session store, repository signal, …). This class
 * only answers three questions the UI needs in order to feel instantaneous:
 *
 *  1. Is there renderable resident data for the tenant we are looking at?
 *  2. Is that data still fresh, or should it be revalidated in the background?
 *  3. Is an identical request already in flight (so we do not duplicate it)?
 *
 * INVARIANT: the server stays the source of truth. Resident data is only a
 * render shortcut; every read either is inside its TTL or triggers a refresh.
 *
 * INVARIANT: data is stamped with the tenant key it was loaded for. A different
 * tenant key reports `empty`, so financial data can never be reused across
 * businesses.
 */
export type ResidentFreshness = 'empty' | 'fresh' | 'stale';

export interface ResidentReadOptions {
  /** Bypass the TTL and revalidate now (explicit user-triggered refresh). */
  readonly force?: boolean;
}

export interface ResidentRead<T> {
  /** Freshness at the moment of the read, before any revalidation started. */
  readonly freshness: ResidentFreshness;
  /** True when resident data exists for this tenant and can be rendered now. */
  readonly servedFromCache: boolean;
  /** True when a network revalidation was started (or joined) by this read. */
  readonly revalidating: boolean;
  /**
   * Settles when the revalidation triggered by this read finishes.
   * Resolves with `null` when no revalidation was necessary.
   */
  readonly settled: Promise<T | null>;
}

/** Default resident window for operational lists. */
export const DEFAULT_RESIDENT_TTL_MS = 30_000;

export class ResidentResource<T> {
  private loadedTenantKey: string | null = null;
  private loadedAt: number | null = null;
  private explicitlyStale = false;

  private inFlight: Promise<T> | null = null;
  private inFlightTenantKey: string | null = null;

  constructor(
    private readonly ttlMs: number = DEFAULT_RESIDENT_TTL_MS,
    private readonly now: () => number = () => Date.now()
  ) {}

  freshnessFor(tenantKey: string | null): ResidentFreshness {
    if (this.loadedAt === null || this.loadedTenantKey !== tenantKey) {
      return 'empty';
    }
    if (this.explicitlyStale) {
      return 'stale';
    }
    return this.now() - this.loadedAt <= this.ttlMs ? 'fresh' : 'stale';
  }

  hasResidentDataFor(tenantKey: string | null): boolean {
    return this.freshnessFor(tenantKey) !== 'empty';
  }

  /**
   * Stale-while-revalidate read.
   * Fresh resident data short-circuits without touching the network.
   */
  read(
    tenantKey: string | null,
    loader: () => Promise<T>,
    options: ResidentReadOptions = {}
  ): ResidentRead<T> {
    const freshness = this.freshnessFor(tenantKey);
    const servedFromCache = freshness !== 'empty';

    if (freshness === 'fresh' && options.force !== true) {
      return {
        freshness,
        servedFromCache: true,
        revalidating: false,
        settled: Promise.resolve(null),
      };
    }

    return {
      freshness,
      servedFromCache,
      revalidating: true,
      settled: this.load(tenantKey, loader),
    };
  }

  /**
   * Unconditional load that joins an identical in-flight request instead of
   * issuing a duplicate one.
   */
  load(tenantKey: string | null, loader: () => Promise<T>): Promise<T> {
    if (this.inFlight !== null && this.inFlightTenantKey === tenantKey) {
      return this.inFlight;
    }

    const settle = (succeeded: boolean): void => {
      if (this.inFlight !== pending) {
        return;
      }
      this.inFlight = null;
      this.inFlightTenantKey = null;
      if (succeeded) {
        this.loadedTenantKey = tenantKey;
        this.loadedAt = this.now();
        this.explicitlyStale = false;
      }
    };

    const pending: Promise<T> = invoke(loader).then(
      (value) => {
        settle(true);
        return value;
      },
      (error: unknown) => {
        settle(false);
        throw error;
      }
    );

    this.inFlight = pending;
    this.inFlightTenantKey = tenantKey;
    // A caller may legitimately ignore `settled`; keep failures from surfacing
    // as unhandled rejections without hiding them from real awaiters.
    pending.catch(() => undefined);

    return pending;
  }

  /**
   * Start a fresh load that supersedes any in-flight request.
   * Used after a mutation, where joining a request issued *before* the mutation
   * would return a position/list that predates it.
   */
  reload(tenantKey: string | null, loader: () => Promise<T>): Promise<T> {
    this.inFlight = null;
    this.inFlightTenantKey = null;
    return this.load(tenantKey, loader);
  }

  /**
   * Keep resident data renderable but force a background revalidation on the
   * next read. Used after mutations that already updated the list locally.
   */
  markStale(): void {
    this.explicitlyStale = true;
  }

  /**
   * Drop resident data entirely: the next read is a cold load.
   * Used when the data is no longer trustworthy for the current tenant.
   */
  invalidate(): void {
    this.loadedTenantKey = null;
    this.loadedAt = null;
    this.explicitlyStale = false;
  }
}

function invoke<T>(loader: () => Promise<T>): Promise<T> {
  try {
    return loader();
  } catch (error: unknown) {
    return Promise.reject(error);
  }
}
