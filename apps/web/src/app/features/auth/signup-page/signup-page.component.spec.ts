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

import { SignupPageComponent } from './signup-page.component';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';

describe('SignupPageComponent', () => {
  let fixture: ComponentFixture<SignupPageComponent>;
  let component: SignupPageComponent;
  let mockAuthSession: { signUp: ReturnType<typeof vi.fn> };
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
    mockAuthSession = { signUp: vi.fn() };
    mockRouter = { navigateByUrl: vi.fn(), navigate: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [SignupPageComponent],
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

    fixture = TestBed.createComponent(SignupPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function fillValidForm(): void {
    component.email.set('new-owner@negocio.com');
    component.password.set('secret123');
    component.confirmPassword.set('secret123');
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
    expect(el.querySelector('[data-testid="signup-not-configured"]')).not.toBeNull();
    const submitBtn = el.querySelector('[data-testid="btn-signup-submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('keeps submit disabled until email, password and confirmation are valid', async () => {
    await setup(configuredAppConfig);
    const el = fixture.nativeElement as HTMLElement;
    const submitBtn = el.querySelector('[data-testid="btn-signup-submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    component.email.set('new-owner@negocio.com');
    component.password.set('secret123');
    component.confirmPassword.set('mismatch');
    fixture.detectChanges();
    expect(submitBtn.disabled).toBe(true);

    component.confirmPassword.set('secret123');
    fixture.detectChanges();
    expect(submitBtn.disabled).toBe(false);
  });

  it('signs up and navigates directly to returnUrl when Supabase returns a session immediately', async () => {
    await setup(configuredAppConfig, { returnUrl: '/invite/token-123' });
    mockAuthSession.signUp.mockReturnValue(of({ status: 'signed-in' }));

    fillValidForm();
    component.submit();

    expect(mockAuthSession.signUp).toHaveBeenCalledWith(
      { email: 'new-owner@negocio.com', password: 'secret123' },
      expect.stringContaining('returnUrl=%2Finvite%2Ftoken-123')
    );
    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/invite/token-123');
  });

  it('defaults to root when no returnUrl is present on immediate-session signup', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signUp.mockReturnValue(of({ status: 'signed-in' }));

    fillValidForm();
    component.submit();

    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('shows a generic pending state, without navigating, when email confirmation is required', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signUp.mockReturnValue(of({ status: 'confirmation-required' }));

    fillValidForm();
    component.submit();
    fixture.detectChanges();

    expect(mockRouter.navigateByUrl).not.toHaveBeenCalled();
    expect(component.view()).toBe('pending');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="signup-pending-message"]')).not.toBeNull();
  });

  it('shows the identical generic pending state for an already-registered email (no enumeration)', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signUp.mockReturnValue(of({ status: 'already-registered' }));

    fillValidForm();
    component.submit();
    fixture.detectChanges();

    expect(mockRouter.navigateByUrl).not.toHaveBeenCalled();
    expect(component.view()).toBe('pending');
    const el = fixture.nativeElement as HTMLElement;
    const pendingMessage = el.querySelector('[data-testid="signup-pending-message"]')?.textContent;
    expect(pendingMessage).toContain('Si tu correo no tenía una cuenta');
  });

  it('displays a safe error message and re-enables the form on sign-up failure', async () => {
    await setup(configuredAppConfig);
    mockAuthSession.signUp.mockReturnValue(
      throwError(() => new Error('La contraseña no cumple los requisitos mínimos de seguridad.'))
    );

    fillValidForm();
    component.submit();
    fixture.detectChanges();

    expect(component.isSubmitting()).toBe(false);
    expect(component.errorMessage()).toBe(
      'La contraseña no cumple los requisitos mínimos de seguridad.'
    );
    expect(component.view()).toBe('form');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="signup-error"]')).not.toBeNull();
  });

  it('navigates back to /login preserving returnUrl from "Ya tengo cuenta"', async () => {
    await setup(configuredAppConfig, { returnUrl: '/invite/token-123' });
    const el = fixture.nativeElement as HTMLElement;
    const goToLoginBtn = el.querySelector('[data-testid="btn-go-to-login"]') as HTMLButtonElement;

    goToLoginBtn.click();

    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/invite/token-123' },
    });
  });

  it('toggles password visibility between masked and plain text', async () => {
    await setup(configuredAppConfig);
    const el = fixture.nativeElement as HTMLElement;
    const passwordInput = el.querySelector(
      '[data-testid="signup-password-input"]'
    ) as HTMLInputElement;
    const toggleBtn = el.querySelector(
      '[data-testid="btn-toggle-signup-password-visibility"]'
    ) as HTMLButtonElement;

    expect(passwordInput.type).toBe('password');
    toggleBtn.click();
    fixture.detectChanges();
    expect(passwordInput.type).toBe('text');
  });

  it('renders the desktop split layout with the signup form directly', async () => {
    setViewportWidth(1280);
    await setup(configuredAppConfig);

    const el = fixture.nativeElement as HTMLElement;
    expect(component.isDesktop()).toBe(true);
    expect(el.querySelector('.desktop-layout')).not.toBeNull();
    expect(el.querySelector('[data-testid="signup-email-input"]')).not.toBeNull();
  });

  it('renders the signup form directly on mobile, with no separate hero state', async () => {
    setViewportWidth(390);
    await setup(configuredAppConfig);

    const el = fixture.nativeElement as HTMLElement;
    expect(component.isDesktop()).toBe(false);
    expect(el.querySelector('.mobile-form')).not.toBeNull();
    expect(el.querySelector('[data-testid="signup-email-input"]')).not.toBeNull();
  });
});
