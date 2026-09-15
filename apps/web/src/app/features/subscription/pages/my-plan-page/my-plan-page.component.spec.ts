import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import {
  CloseCircleOutline,
  InfoCircleOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';
import { provideNzIcons } from 'ng-zorro-antd/icon';

import { SubscriptionStore } from '../../data-access/subscription.store';
import { SubscriptionOverview } from '../../domain/subscription.model';
import { MyPlanPageComponent } from './my-plan-page.component';

const overview: SubscriptionOverview = {
  business_id: 'business-a',
  subscription: {
    id: 'subscription-a',
    status: 'ACTIVE',
    plan: {
      id: 'plan-a',
      code: 'CONFIGURED_PLAN',
      display_name: 'Plan configurado',
      description: 'Datos provenientes del catálogo.',
      is_active: true,
      is_visible: true,
      sort_order: 0,
      entitlements: [],
    },
    created_at: '2026-09-14T00:00:00Z',
    updated_at: '2026-09-14T00:00:00Z',
  },
  capabilities: [
    {
      key: 'reports.basic',
      display_name: 'Reportes básicos',
      description: 'Consulta de reportes configurados.',
      value_type: 'BOOLEAN',
      enabled: true,
      boolean_value: true,
      limit: null,
      usage: null,
      is_visible: true,
      sort_order: 0,
    },
    {
      key: 'exports.enabled',
      display_name: 'Exportaciones',
      description: null,
      value_type: 'BOOLEAN',
      enabled: false,
      boolean_value: false,
      limit: null,
      usage: null,
      is_visible: true,
      sort_order: 1,
    },
    {
      key: 'team.users',
      display_name: 'Usuarios del equipo',
      description: null,
      value_type: 'LIMIT',
      enabled: true,
      boolean_value: null,
      limit: 5,
      usage: 2,
      is_visible: true,
      sort_order: 2,
    },
  ],
  billing_management_configured: false,
};

describe('MyPlanPageComponent', () => {
  const state = signal<'loading' | 'empty' | 'error' | 'ready'>('loading');
  const currentOverview = signal<SubscriptionOverview | null>(null);
  const errorMessage = signal<string | null>(null);
  const reload = vi.fn();

  beforeEach(async () => {
    state.set('loading');
    currentOverview.set(null);
    errorMessage.set(null);
    reload.mockReset();

    await TestBed.configureTestingModule({
      imports: [MyPlanPageComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideNzIcons([InfoCircleOutline, SyncOutline, CloseCircleOutline]),
        {
          provide: SubscriptionStore,
          useValue: { state, overview: currentOverview, errorMessage, reload },
        },
      ],
    }).compileComponents();
  });

  it('shows the loading state while the current plan is requested', () => {
    const fixture = TestBed.createComponent(MyPlanPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="subscription-loading"]'),
    ).toBeTruthy();
  });

  it('shows a diagnostic error and retries through the store', () => {
    state.set('error');
    errorMessage.set('Servicio temporalmente no disponible.');
    const fixture = TestBed.createComponent(MyPlanPageComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-testid="subscription-error"]')?.textContent).toContain(
      'Servicio temporalmente no disponible.',
    );
    (host.querySelector('.banner-action-btn') as HTMLButtonElement).click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('shows an explicit empty state when the business has no subscription', () => {
    state.set('empty');
    const fixture = TestBed.createComponent(MyPlanPageComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="subscription-empty"]')?.textContent,
    ).toContain('no tiene un plan asociado');
  });

  it('renders real plan data plus enabled, disabled, limit and usage states', () => {
    state.set('ready');
    currentOverview.set(overview);
    const fixture = TestBed.createComponent(MyPlanPageComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-testid="subscription-ready"]')?.textContent).toContain(
      'Plan configurado',
    );
    expect(host.textContent).toContain('CONFIGURED_PLAN');
    expect(host.querySelector('[data-testid="capability-reports.basic"]')?.textContent).toContain(
      'Habilitada',
    );
    expect(host.querySelector('[data-testid="capability-exports.enabled"]')?.textContent).toContain(
      'No habilitada',
    );
    expect(host.querySelector('[data-testid="capability-team.users"]')?.textContent).toContain(
      'Límite: 5',
    );
    expect(host.querySelector('[data-testid="capability-team.users"]')?.textContent).toContain(
      'Uso: 2 de 5',
    );
    expect(host.textContent).not.toContain('Próximo cobro');
    expect(host.textContent).not.toContain('Renovación');
  });
});
