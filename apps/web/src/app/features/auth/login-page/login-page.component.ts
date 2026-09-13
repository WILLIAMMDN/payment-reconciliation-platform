import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { APP_CONFIG } from '../../../core/config/app-config.token';

/**
 * Focused Supabase Auth login page (AUTH-002). Routed outside the app shell
 * (no business context yet at this point). On success, navigates to the
 * `returnUrl` captured by `authGuard`, defaulting to the app root.
 */
@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css',
})
export class LoginPageComponent {
  private readonly authSession = inject(AuthSessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly config = inject(APP_CONFIG);

  readonly email = signal<string>('');
  readonly password = signal<string>('');
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly isAuthConfigured = computed(
    () => !!(this.config.supabaseUrl && this.config.supabasePublishableKey)
  );

  readonly isValid = computed(() => {
    const email = this.email().trim();
    const password = this.password();
    return email.length > 0 && email.includes('@') && password.length >= 6;
  });

  submit(): void {
    if (!this.isValid() || this.isSubmitting() || !this.isAuthConfigured()) {
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    this.authSession
      .signIn({ email: this.email().trim(), password: this.password() })
      .subscribe({
        next: () => {
          this.isSubmitting.set(false);
          const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/';
          this.router.navigateByUrl(returnUrl);
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          this.errorMessage.set(
            err instanceof Error ? err.message : 'No se pudo iniciar sesión. Intenta nuevamente.'
          );
        },
      });
  }
}
