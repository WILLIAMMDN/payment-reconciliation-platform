import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { APP_CONFIG } from '../../../core/config/app-config.token';

type LoginMode = 'sign-in' | 'request-reset' | 'update-password';

/** Mobile renders the Figma 25:30 marketing hero first; the existing
 * functional credential form (unchanged behavior) is a second state on the
 * same page, entered via "Iniciar sesión". Desktop always shows the form
 * directly (node 88:3 has no separate hero state). */
type MobileView = 'hero' | 'form';

/** Below this width the mobile 25:30 experience renders; at/above it the
 * desktop 88:3 split layout renders. Matches jsdom's default 1024px test
 * viewport, so existing desktop-mode specs are unaffected. */
const DESKTOP_MIN_WIDTH = 1024;

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [FormsModule, NzIconDirective, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css',
})
export class LoginPageComponent {
  private readonly authSession = inject(AuthSessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly config = inject(APP_CONFIG);

  readonly mode = signal<LoginMode>(
    this.route.snapshot.queryParamMap.get('recovery') === '1'
      ? 'update-password'
      : 'sign-in'
  );
  readonly email = signal<string>('');
  readonly password = signal<string>('');
  readonly newPassword = signal<string>('');
  readonly confirmPassword = signal<string>('');
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly infoMessage = signal<string | null>(null);

  readonly isPasswordVisible = signal<boolean>(false);
  readonly isNewPasswordVisible = signal<boolean>(false);
  readonly isConfirmPasswordVisible = signal<boolean>(false);

  /**
   * UI-only preference, on by default. The Supabase client is configured
   * with `persistSession: true` (see supabase-client.token.ts) so the
   * session already survives browser restarts regardless of this checkbox —
   * there is no "session-only" mode to legitimately opt out of without a
   * custom storage adapter, which is out of scope for this UI task. Kept
   * for design fidelity and never read by the sign-in call.
   */
  readonly rememberMe = signal<boolean>(true);

  readonly isDesktop = signal<boolean>(this.readIsDesktop());
  readonly mobileView = signal<MobileView>(this.mode() === 'sign-in' ? 'hero' : 'form');

  readonly showMobileHero = computed(
    () => !this.isDesktop() && this.mobileView() === 'hero' && this.mode() === 'sign-in'
  );

  readonly isAuthConfigured = computed(
    () => !!(this.config.supabaseUrl && this.config.supabasePublishableKey)
  );

  readonly isValid = computed(() => {
    if (this.mode() === 'request-reset') {
      const email = this.email().trim();
      return email.length > 0 && email.includes('@');
    }
    if (this.mode() === 'update-password') {
      return (
        this.newPassword().length >= 8 &&
        this.newPassword() === this.confirmPassword()
      );
    }
    const email = this.email().trim();
    return email.length > 0 && email.includes('@') && this.password().length >= 6;
  });

  openPasswordRecovery(): void {
    this.mode.set('request-reset');
    this.errorMessage.set(null);
    this.infoMessage.set(null);
  }

  backToSignIn(): void {
    this.mode.set('sign-in');
    this.errorMessage.set(null);
    this.infoMessage.set(null);
  }

  togglePasswordVisibility(): void {
    this.isPasswordVisible.update((visible) => !visible);
  }

  toggleNewPasswordVisibility(): void {
    this.isNewPasswordVisible.update((visible) => !visible);
  }

  toggleConfirmPasswordVisibility(): void {
    this.isConfirmPasswordVisible.update((visible) => !visible);
  }

  /** Mobile "Iniciar sesión" on the marketing hero: reveals the existing
   * functional credential form as a second state on the same page. */
  enterCredentialForm(): void {
    this.mobileView.set('form');
  }

  /** "Crear cuenta" (hero and credential-form variants): navigates to the
   * public /signup route, preserving returnUrl (e.g. an invitation link) so
   * it survives the account-creation detour. */
  goToSignup(): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    this.router.navigate(['/signup'], returnUrl ? { queryParams: { returnUrl } } : {});
  }

  /** Sensible back navigation from the mobile credential form: return to the
   * marketing hero, but only from plain sign-in — recovery/update-password
   * flows have their own explicit exits and should not be interrupted. */
  exitToMobileHero(): void {
    if (this.mode() === 'sign-in') {
      this.mobileView.set('hero');
    }
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.isDesktop.set(this.readIsDesktop());
  }

  private readIsDesktop(): boolean {
    return typeof window === 'undefined' || window.innerWidth >= DESKTOP_MIN_WIDTH;
  }

  submit(): void {
    if (!this.isValid() || this.isSubmitting() || !this.isAuthConfigured()) {
      return;
    }

    if (this.mode() === 'request-reset') {
      this.requestReset();
      return;
    }
    if (this.mode() === 'update-password') {
      this.updatePassword();
      return;
    }
    this.signIn();
  }

  signInWithGoogle(): void {
    if (this.isSubmitting() || !this.isAuthConfigured()) {
      return;
    }
    this.beginSubmission();
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/';
    const redirectTo = `${window.location.origin}${returnUrl}`;
    this.authSession.signInWithGoogle(redirectTo).subscribe({
      next: () => {
        this.isSubmitting.set(false);
      },
      error: (err: unknown) => this.handleError(err, 'No se pudo iniciar sesión con Google.'),
    });
  }

  private signIn(): void {
    this.beginSubmission();
    this.authSession
      .signIn({ email: this.email().trim(), password: this.password() })
      .subscribe({
        next: () => {
          this.isSubmitting.set(false);
          const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/';
          this.router.navigateByUrl(returnUrl);
        },
        error: (err: unknown) => this.handleError(err, 'No se pudo iniciar sesión.'),
      });
  }

  private requestReset(): void {
    this.beginSubmission();
    const redirectTo = `${window.location.origin}/login?recovery=1`;
    this.authSession.requestPasswordReset(this.email().trim(), redirectTo).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.infoMessage.set(
          'Si existe una cuenta con ese correo, recibirás un enlace para restablecer tu contraseña.'
        );
      },
      error: (err: unknown) =>
        this.handleError(err, 'No se pudo solicitar la recuperación de contraseña.'),
    });
  }

  private updatePassword(): void {
    this.beginSubmission();
    this.authSession.updatePassword(this.newPassword()).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.router.navigateByUrl('/');
      },
      error: (err: unknown) =>
        this.handleError(err, 'No se pudo actualizar la contraseña.'),
    });
  }

  private beginSubmission(): void {
    this.isSubmitting.set(true);
    this.errorMessage.set(null);
    this.infoMessage.set(null);
  }

  private handleError(err: unknown, fallback: string): void {
    this.isSubmitting.set(false);
    this.errorMessage.set(err instanceof Error ? err.message : fallback);
  }
}
