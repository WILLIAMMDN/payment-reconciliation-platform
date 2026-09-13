import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  LockOutline,
  ExclamationCircleOutline,
  SyncOutline,
  CheckOutline,
} from '@ant-design/icons-angular/icons';
import { of, throwError } from 'rxjs';

import { LoginPageComponent } from './login-page.component';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('LoginPageComponent', () => {
  let fixture: ComponentFixture<LoginPageComponent>;
  let component: LoginPageComponent;
  let mockAuthSession: { signIn: ReturnType<typeof vi.fn> };
  let mockRouter: { navigateByUrl: ReturnType<typeof vi.fn> };

  const configuredAppConfig: AppConfig = {
    appName: 'Test App',
    appVersion: '1.0.0',
    environment: 'production',
    apiBaseUrl: '/api/v1',
    telemetryEnabled: false,
    devContext: { defaultBusinessId: '', defaultUserId: '' },
    supabaseUrl: 'https://project.supabase.co',
    supabasePublishableKey: 'publishable-key',
  };

  async function setup(config: AppConfig, returnUrl: string | null = null) {
    mockAuthSession = { signIn: vi.fn() };
    mockRouter = { navigateByUrl: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        provideAnimationsAsync(),
        provideNzIcons([LockOutline, ExclamationCircleOutline, SyncOutline, CheckOutline]),
        { provide: APP_CONFIG, useValue: config },
        { provide: AuthSessionService, useValue: mockAuthSession },
        { provide: Router, useValue: mockRouter },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}) },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('shows a configuration notice and disables submit when Supabase is unconfigured', async () => {
    await setup({
      appName: 'Test App',
      appVersion: '1.0.0',
      environment: 'production',
      apiBaseUrl: '/api/v1',
      telemetryEnabled: false,
      devContext: { defaultBusinessId: '', defaultUserId: '' },
      supabaseUrl: '',
      supabasePublishableKey: '',
    });

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="login-not-configured"]')).not.toBeNull();

    const submitBtn = el.querySelector('[data-testid="btn-login-submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('keeps submit disabled until email and password are valid', async () => {
    await setup(configuredAppConfig);

    const el = fixture.nativeElement as HTMLElement;
    const submitBtn = el.querySelector('[data-testid="btn-login-submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    component.email.set('owner@negocio.com');
    component.password.set('secret1');
    fixture.detectChanges();

    expect(submitBtn.disabled).toBe(false);
  });

  it('signs in and navigates to the returnUrl on success', async () => {
    await setup(configuredAppConfig, '/reports');
    mockAuthSession.signIn.mockReturnValue(of({ id: 'user-1', email: 'owner@negocio.com' }));

    component.email.set('owner@negocio.com');
    component.password.set('secret1');
    component.submit();

    expect(mockAuthSession.signIn).toHaveBeenCalledWith({
      email: 'owner@negocio.com',
      password: 'secret1',
    });
    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/reports');
  });

  it('defaults to root when no returnUrl is present', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signIn.mockReturnValue(of({ id: 'user-1', email: 'owner@negocio.com' }));

    component.email.set('owner@negocio.com');
    component.password.set('secret1');
    component.submit();

    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('displays a safe error message and re-enables the form on failure', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signIn.mockReturnValue(throwError(() => new Error('Correo o contraseña incorrectos.')));

    component.email.set('owner@negocio.com');
    component.password.set('wrongpass');
    component.submit();
    fixture.detectChanges();

    expect(component.isSubmitting()).toBe(false);
    expect(component.errorMessage()).toBe('Correo o contraseña incorrectos.');

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="login-error"]')?.textContent).toContain(
      'Correo o contraseña incorrectos.'
    );
  });
});
