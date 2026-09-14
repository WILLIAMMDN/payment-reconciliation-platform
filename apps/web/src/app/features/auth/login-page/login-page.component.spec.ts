import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckOutline,
  ExclamationCircleOutline,
  LockOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';
import { of, throwError } from 'rxjs';

import { LoginPageComponent } from './login-page.component';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('LoginPageComponent', () => {
  let fixture: ComponentFixture<LoginPageComponent>;
  let component: LoginPageComponent;
  let mockAuthSession: {
    signIn: ReturnType<typeof vi.fn>;
    signInWithGoogle: ReturnType<typeof vi.fn>;
    requestPasswordReset: ReturnType<typeof vi.fn>;
    updatePassword: ReturnType<typeof vi.fn>;
  };
  let mockRouter: { navigateByUrl: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn> };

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

  const originalInnerWidth = window.innerWidth;

  function setViewportWidth(width: number): void {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: width,
    });
  }

  afterEach(() => {
    setViewportWidth(originalInnerWidth);
  });

  async function setup(config: AppConfig, query: Record<string, string> = {}) {
    mockAuthSession = {
      signIn: vi.fn(),
      signInWithGoogle: vi.fn(),
      requestPasswordReset: vi.fn(),
      updatePassword: vi.fn(),
    };
    mockRouter = { navigateByUrl: vi.fn(), navigate: vi.fn() };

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
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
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

  it('keeps sign-in disabled until email and password are valid', async () => {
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
    await setup(configuredAppConfig, { returnUrl: '/reports' });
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

  it('displays a safe error message and re-enables the form on sign-in failure', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signIn.mockReturnValue(
      throwError(() => new Error('Correo o contraseña incorrectos.'))
    );

    component.email.set('owner@negocio.com');
    component.password.set('wrongpass');
    component.submit();
    fixture.detectChanges();

    expect(component.isSubmitting()).toBe(false);
    expect(component.errorMessage()).toBe('Correo o contraseña incorrectos.');
  });

  it('requests a reset email without revealing whether the account exists', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.requestPasswordReset.mockReturnValue(of(void 0));

    component.openPasswordRecovery();
    component.email.set('owner@negocio.com');
    component.submit();
    fixture.detectChanges();

    expect(mockAuthSession.requestPasswordReset).toHaveBeenCalledOnce();
    expect(mockAuthSession.requestPasswordReset.mock.calls[0][0]).toBe('owner@negocio.com');
    expect(mockAuthSession.requestPasswordReset.mock.calls[0][1]).toContain('/login?recovery=1');
    expect(component.infoMessage()).toContain('Si existe una cuenta');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="login-info"]')).not.toBeNull();
  });

  it('enters password-update mode from a recovery redirect and saves matching passwords', async () => {
    await setup(configuredAppConfig, { recovery: '1' });
    mockAuthSession.updatePassword.mockReturnValue(of(void 0));

    expect(component.mode()).toBe('update-password');
    component.newPassword.set('new-secret-123');
    component.confirmPassword.set('new-secret-123');
    expect(component.isValid()).toBe(true);

    component.submit();

    expect(mockAuthSession.updatePassword).toHaveBeenCalledWith('new-secret-123');
    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('renders the desktop split layout with the credential form directly, no marketing hero', async () => {
    setViewportWidth(1280);
    await setup(configuredAppConfig);

    const el = fixture.nativeElement as HTMLElement;
    expect(component.isDesktop()).toBe(true);
    expect(el.querySelector('.desktop-layout')).not.toBeNull();
    expect(el.querySelector('[data-testid="login-email-input"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="btn-mobile-enter-form"]')).toBeNull();
  });

  it('renders the mobile marketing hero (not the form) on first load at a narrow viewport', async () => {
    setViewportWidth(390);
    await setup(configuredAppConfig);

    const el = fixture.nativeElement as HTMLElement;
    expect(component.isDesktop()).toBe(false);
    expect(component.mobileView()).toBe('hero');
    expect(el.querySelector('[data-testid="btn-mobile-enter-form"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="login-email-input"]')).toBeNull();
  });

  it('reveals the existing credential form from the mobile hero and can navigate back', async () => {
    setViewportWidth(390);
    await setup(configuredAppConfig);
    const el = fixture.nativeElement as HTMLElement;

    (el.querySelector('[data-testid="btn-mobile-enter-form"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(component.mobileView()).toBe('form');
    expect(el.querySelector('[data-testid="login-email-input"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="login-password-input"]')).not.toBeNull();

    const backBtn = el.querySelector('[data-testid="btn-mobile-back"]') as HTMLButtonElement;
    expect(backBtn).not.toBeNull();
    backBtn.click();
    fixture.detectChanges();

    expect(component.mobileView()).toBe('hero');
    expect(el.querySelector('[data-testid="btn-mobile-enter-form"]')).not.toBeNull();
  });

  it('jumps straight to the credential form on mobile for a recovery redirect, skipping the hero', async () => {
    setViewportWidth(390);
    await setup(configuredAppConfig, { recovery: '1' });

    const el = fixture.nativeElement as HTMLElement;
    expect(component.mobileView()).toBe('form');
    expect(el.querySelector('[data-testid="new-password-input"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="btn-mobile-back"]')).toBeNull();
  });

  it('toggles password visibility between masked and plain text', async () => {
    await setup(configuredAppConfig);
    const el = fixture.nativeElement as HTMLElement;
    const passwordInput = el.querySelector(
      '[data-testid="login-password-input"]'
    ) as HTMLInputElement;
    const toggleBtn = el.querySelector(
      '[data-testid="btn-toggle-password-visibility"]'
    ) as HTMLButtonElement;

    expect(passwordInput.type).toBe('password');
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

    toggleBtn.click();
    fixture.detectChanges();

    expect(passwordInput.type).toBe('text');
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

    toggleBtn.click();
    fixture.detectChanges();

    expect(passwordInput.type).toBe('password');
  });

  it('navigates to /signup when "Crear cuenta" is clicked from the credential form', async () => {
    await setup(configuredAppConfig);
    const el = fixture.nativeElement as HTMLElement;
    const createAccountBtn = el.querySelector(
      '[data-testid="btn-create-account"]'
    ) as HTMLButtonElement;

    expect(createAccountBtn.disabled).toBe(false);
    createAccountBtn.click();

    expect(mockRouter.navigate).toHaveBeenCalledWith(['/signup'], {});
  });

  it('preserves returnUrl when navigating to /signup', async () => {
    await setup(configuredAppConfig, { returnUrl: '/invite/token-123' });
    const el = fixture.nativeElement as HTMLElement;
    const createAccountBtn = el.querySelector(
      '[data-testid="btn-create-account"]'
    ) as HTMLButtonElement;

    createAccountBtn.click();

    expect(mockRouter.navigate).toHaveBeenCalledWith(['/signup'], {
      queryParams: { returnUrl: '/invite/token-123' },
    });
  });

  it('navigates to /signup from the mobile hero "Crear cuenta" entry point', async () => {
    setViewportWidth(390);
    await setup(configuredAppConfig);
    const el = fixture.nativeElement as HTMLElement;
    const createAccountHeroBtn = el.querySelector(
      '[data-testid="btn-create-account-hero"]'
    ) as HTMLButtonElement;

    expect(createAccountHeroBtn.disabled).toBe(false);
    createAccountHeroBtn.click();

    expect(mockRouter.navigate).toHaveBeenCalledWith(['/signup'], {});
  });

  it('triggers signInWithGoogle with the current origin and returnUrl when Google button is clicked', async () => {
    await setup(configuredAppConfig, { returnUrl: '/dashboard' });
    mockAuthSession.signInWithGoogle.mockReturnValue(of(void 0));
    const el = fixture.nativeElement as HTMLElement;
    const googleBtn = el.querySelector('[data-testid="btn-login-google"]') as HTMLButtonElement;

    expect(googleBtn).not.toBeNull();
    expect(googleBtn.disabled).toBe(false);

    googleBtn.click();

    expect(mockAuthSession.signInWithGoogle).toHaveBeenCalledWith(
      `${window.location.origin}/dashboard`
    );
  });

  it('displays an error message when signInWithGoogle fails', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signInWithGoogle.mockReturnValue(
      throwError(() => new Error('Google OAuth failed'))
    );
    const el = fixture.nativeElement as HTMLElement;
    const googleBtn = el.querySelector('[data-testid="btn-login-google"]') as HTMLButtonElement;

    googleBtn.click();
    fixture.detectChanges();

    expect(component.isSubmitting()).toBe(false);
    expect(component.errorMessage()).toBe('Google OAuth failed');
  });
});
