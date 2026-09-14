import { ApplicationRef, Injectable, NgZone, inject } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { Observable, catchError, filter, of, switchMap, take } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import { AuthState } from '../auth/auth-state.service';

/** Marks a route whose chunk is worth fetching before the user asks for it. */
export const PRELOAD_PRIMARY_ROUTE = { preload: true } as const;

/**
 * Preloads the chunks an operator almost always opens right after signing in
 * (Dashboard, Ventas / Nueva venta, Pagos and Caja) so the first navigation to
 * each is instant instead of waiting on a lazy chunk download.
 *
 * Three rules keep this from working against the initial paint:
 *
 *  1. Only routes explicitly marked with `data: { preload: true }` are eligible.
 *     Reports, Team, evidence review and onboarding stay lazy.
 *  2. Nothing is fetched until the application is stable, i.e. the screen the
 *     user is looking at is already usable.
 *  3. The fetch is then deferred to browser idle time, so it competes with
 *     neither rendering nor the operational API calls of the current page.
 *
 * Routes behind the authenticated shell are only preloaded once a session
 * exists, so a visitor sitting on the login screen never downloads them.
 */
@Injectable({
  providedIn: 'root',
})
export class PrimaryRoutesPreloadStrategy implements PreloadingStrategy {
  private readonly appRef = inject(ApplicationRef);
  private readonly zone = inject(NgZone);
  private readonly authState = inject(AuthState);
  private readonly config = inject(APP_CONFIG);

  /**
   * The router asks again on every NavigationEnd until a route is loaded.
   * Routes already scheduled are skipped so a deferred preload is never queued
   * more than once.
   */
  private readonly scheduled = new WeakSet<Route>();

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (route.data?.['preload'] !== true) {
      return of(null);
    }

    if (!this.isSessionReady()) {
      return of(null);
    }

    if (this.scheduled.has(route)) {
      return of(null);
    }
    this.scheduled.add(route);

    return this.appStable().pipe(
      switchMap(() => this.whenIdle()),
      switchMap(() => load()),
      catchError(() => {
        // A failed preload is a missed optimisation, never a user-facing error:
        // the chunk is fetched again on real navigation.
        this.scheduled.delete(route);
        return of(null);
      })
    );
  }

  /**
   * Development keeps its login-free flow, so there is no session to wait for.
   */
  private isSessionReady(): boolean {
    return this.config.environment === 'development' || this.authState.isAuthenticated();
  }

  private appStable(): Observable<boolean> {
    return this.appRef.isStable.pipe(
      filter((stable) => stable),
      take(1)
    );
  }

  private whenIdle(): Observable<void> {
    return new Observable<void>((subscriber) => {
      const emit = (): void => {
        subscriber.next();
        subscriber.complete();
      };

      const idle = (globalThis as { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number })
        .requestIdleCallback;

      // Outside the Angular zone: a preload must not schedule change detection.
      return this.zone.runOutsideAngular(() => {
        if (typeof idle === 'function') {
          const handle = idle(emit, { timeout: PRELOAD_IDLE_TIMEOUT_MS });
          return () => cancelIdle(handle);
        }
        const handle = setTimeout(emit, PRELOAD_FALLBACK_DELAY_MS);
        return () => clearTimeout(handle);
      });
    });
  }
}

/** Upper bound before a browser with no idle gap preloads anyway. */
const PRELOAD_IDLE_TIMEOUT_MS = 2_000;
/** Delay used where `requestIdleCallback` is unavailable (Safari, jsdom). */
const PRELOAD_FALLBACK_DELAY_MS = 500;

function cancelIdle(handle: number): void {
  const cancel = (globalThis as { cancelIdleCallback?: (handle: number) => void })
    .cancelIdleCallback;
  if (typeof cancel === 'function') {
    cancel(handle);
  }
}
