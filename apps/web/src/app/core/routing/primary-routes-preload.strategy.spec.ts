import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Route } from '@angular/router';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PRELOAD_PRIMARY_ROUTE,
  PrimaryRoutesPreloadStrategy,
} from './primary-routes-preload.strategy';
import { APP_CONFIG, AppConfig } from '../config/app-config.token';
import { AuthState } from '../auth/auth-state.service';
import { routes } from '../../app.routes';

function config(environment: AppConfig['environment']): AppConfig {
  return {
    environment,
    apiBaseUrl: '/api/v1',
    telemetryEnabled: false,
    devContext: {
      role: 'OWNER',
      defaultBusinessId: 'biz-1',
      defaultUserId: 'user-1',
    },
    supabaseUrl: '',
    supabasePublishableKey: '',
  } as AppConfig;
}

describe('PrimaryRoutesPreloadStrategy', () => {
  let stable$: BehaviorSubject<boolean>;

  function setup(environment: AppConfig['environment'] = 'development') {
    stable$ = new BehaviorSubject<boolean>(false);

    TestBed.configureTestingModule({
      providers: [
        { provide: APP_CONFIG, useValue: config(environment) },
        { provide: ApplicationRef, useValue: { isStable: stable$.asObservable() } },
      ],
    });

    return TestBed.inject(PrimaryRoutesPreloadStrategy);
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('ignores routes that are not marked as primary', async () => {
    const strategy = setup();
    const load = vi.fn().mockReturnValue(of('chunk'));

    await firstValueFrom(strategy.preload({ path: 'reports' } as Route, load));

    expect(load).not.toHaveBeenCalled();
  });

  it('does not preload a marked route before the application is stable', async () => {
    const strategy = setup();
    const load = vi.fn().mockReturnValue(of('chunk'));

    const preloaded = firstValueFrom(
      strategy.preload({ path: 'dashboard', data: PRELOAD_PRIMARY_ROUTE } as Route, load)
    );

    // Still booting: the initial screen must not compete with a preload.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(load).not.toHaveBeenCalled();

    stable$.next(true);
    await preloaded;
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('preloads a marked route once the application is stable and idle', async () => {
    const strategy = setup();
    const load = vi.fn().mockReturnValue(of('chunk'));
    stable$.next(true);

    await firstValueFrom(
      strategy.preload({ path: 'cash', data: PRELOAD_PRIMARY_ROUTE } as Route, load)
    );

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never queues the same route twice across repeated navigations', async () => {
    const strategy = setup();
    const load = vi.fn().mockReturnValue(of('chunk'));
    stable$.next(true);
    const route = { path: 'payments', data: PRELOAD_PRIMARY_ROUTE } as Route;

    await firstValueFrom(strategy.preload(route, load));
    await firstValueFrom(strategy.preload(route, load));
    await firstValueFrom(strategy.preload(route, load));

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('swallows a failed preload so it never surfaces as a user-facing error', async () => {
    const strategy = setup();
    const load = vi.fn().mockReturnValue(
      new (class {
        subscribe(observer: { error: (err: unknown) => void }) {
          observer.error(new Error('chunk 404'));
          return { unsubscribe: () => undefined };
        }
      })() as never
    );
    stable$.next(true);

    await expect(
      firstValueFrom(
        strategy.preload({ path: 'sales', data: PRELOAD_PRIMARY_ROUTE } as Route, load)
      )
    ).resolves.toBeNull();
  });

  it('does not preload authenticated chunks while there is no session', async () => {
    const strategy = setup('production');
    const load = vi.fn().mockReturnValue(of('chunk'));
    stable$.next(true);

    await firstValueFrom(
      strategy.preload({ path: 'dashboard', data: PRELOAD_PRIMARY_ROUTE } as Route, load)
    );
    expect(load).not.toHaveBeenCalled();

    TestBed.inject(AuthState).setStatus('authenticated');

    await firstValueFrom(
      strategy.preload({ path: 'dashboard', data: PRELOAD_PRIMARY_ROUTE } as Route, load)
    );
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('primary route preload configuration', () => {
  const shell = routes.find((route) => route.path === '');
  const children = shell?.children ?? [];

  function childPath(path: string): Route | undefined {
    return children.find((route) => route.path === path);
  }

  it('marks Dashboard, Ventas, Pagos and Caja for preloading', () => {
    for (const path of ['dashboard', 'sales', 'payments', 'cash']) {
      expect(childPath(path)?.data?.['preload']).toBe(true);
    }
  });

  it('leaves secondary modules lazy', () => {
    for (const path of ['reports', 'team']) {
      expect(childPath(path)?.data?.['preload']).toBeUndefined();
    }
  });

  it('keeps unauthenticated routes out of the preload set', () => {
    for (const path of ['login', 'signup', 'invite/:token', '404']) {
      expect(routes.find((route) => route.path === path)?.data?.['preload']).toBeUndefined();
    }
  });
});
