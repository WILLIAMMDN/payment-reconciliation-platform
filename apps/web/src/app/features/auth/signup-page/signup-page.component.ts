import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { APP_CONFIG } from '../../../core/config/app-config.token';

/** Post-submit state of the signup card. `pending` covers both
 * "confirmation required" and "already registered" outcomes — deliberately
 * collapsed into one non-committal state so the UI never confirms whether an
 * email address already has an account (mirrors the password-recovery
 * screen's generic-success pattern). */
type SignupView = 'form' | 'pending';

/** Matches the desktop/mobile split used by the Figma login screen
 * (LOGIN-FIGMA-001) so /signup reuses the same visual language. */
const DESKTOP_MIN_WIDTH = 1024;

/**
 * Public /signup route (ACCOUNT-FLOW-001). Creates exactly one person's
 * Supabase identity via client-side email+password sign-up — never a
 * business and never a shared credential. Business creation/OWNER
 * membership happens afterward, through the existing post-auth bootstrap
 * (BusinessContextService), not here.
 */
@Component({
  selector: 'app-signup-page',
  standalone: true,
  imports: [FormsModule, NzIconDirective, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './signup-page.component.html',
  styleUrls: ['./signup-page.component.css', '../login-page/login-page.component.css'],
})
export class SignupPageComponent {
  private readonly authSession = inject(AuthSessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly config = inject(APP_CONFIG);

  readonly view = signal<SignupView>('form');
  readonly email = signal<string>('');
  readonly password = signal<string>('');
  readonly confirmPassword = signal<string>('');
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly isPasswordVisible = signal<boolean>(false);
  readonly isConfirmPasswordVisible = signal<boolean>(false);

  readonly isDesktop = signal<boolean>(this.readIsDesktop());

  readonly isAuthConfigured = computed(
    () => !!(this.config.supabaseUrl && this.config.supabasePublishableKey)
  );

  readonly isValid = computed(() => {
    const email = this.email().trim();
    return (
      email.length > 0 &&
      email.includes('@') &&
      this.password().length >= 8 &&
      this.password() === this.confirmPassword()
    );
  });

  togglePasswordVisibility(): void {
    this.isPasswordVisible.update((visible) => !visible);
  }

  toggleConfirmPasswordVisibility(): void {
    this.isConfirmPasswordVisible.update((visible) => !visible);
  }

  /** "Ya tengo cuenta" / post-signup CTA: back to /login, preserving
   * returnUrl (e.g. an invitation link) exactly like the reverse trip from
   * the login page's "Crear cuenta". */
  goToLogin(): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    this.router.navigate(['/login'], returnUrl ? { queryParams: { returnUrl } } : {});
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

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const emailRedirectTo = this.buildEmailRedirectTo(returnUrl);

    this.authSession
      .signUp({ email: this.email().trim(), password: this.password() }, emailRedirectTo)
      .subscribe({
        next: (result) => {
          this.isSubmitting.set(false);
          if (result.status === 'signed-in') {
            // Session already exists (project has email confirmation
            // disabled) — route exactly like a sign-in. The shell resolves
            // 0/1/N businesses via the existing bootstrap; identity and
            // business creation stay separate.
            this.router.navigateByUrl(returnUrl || '/');
            return;
          }
          this.view.set('pending');
        },
        error: (err: unknown) => this.handleError(err),
      });
  }

  /** Best-effort returnUrl carry-through for the email-confirmation path:
   * Supabase redirects the browser here after the user opens the
   * confirmation link. The app does not parse session tokens from the URL
   * (detectSessionInUrl is off, matching the existing recovery flow), so the
   * user completes sign-in normally on /login afterward — returnUrl still
   * takes them to the right place from there. */
  private buildEmailRedirectTo(returnUrl: string | null): string {
    const base = `${window.location.origin}/login`;
    return returnUrl ? `${base}?returnUrl=${encodeURIComponent(returnUrl)}` : base;
  }

  private handleError(err: unknown): void {
    this.isSubmitting.set(false);
    this.errorMessage.set(err instanceof Error ? err.message : 'No se pudo crear la cuenta.');
  }
}
