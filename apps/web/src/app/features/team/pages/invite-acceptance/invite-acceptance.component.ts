import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import { HttpErrorResponse } from '@angular/common/http';

import { AuthSessionService } from '../../../../core/auth/auth-session.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { TeamApiService } from '../../data-access/team-api.service';
import { InvitationPreview } from '../../data-access/team-http.models';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';

@Component({
  selector: 'app-invite-acceptance',
  standalone: true,
  imports: [CommonModule, RouterLink, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './invite-acceptance.component.html',
  styleUrl: './invite-acceptance.component.css',
})
export class InviteAcceptanceComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authSession = inject(AuthSessionService);
  private readonly businessContext = inject(BusinessContextService);
  private readonly teamApi = inject(TeamApiService);
  private readonly message = inject(NzMessageService);

  readonly token = signal<string>('');
  readonly isLoading = signal<boolean>(true);
  readonly preview = signal<InvitationPreview | null>(null);
  readonly previewError = signal<string | null>(null);

  readonly isAccepting = signal<boolean>(false);
  readonly acceptSuccess = signal<boolean>(false);
  readonly acceptErrorMessage = signal<string | null>(null);

  readonly isAuthenticated = this.authSession.isAuthenticated;
  readonly currentUser = this.authSession.user;

  // The returnUrl preserving this exact route for login/signup
  readonly returnUrl = computed(() => {
    const t = this.token();
    return t ? `/invite/${t}` : '/';
  });

  readonly isExpired = computed(() => {
    const prev = this.preview();
    if (!prev) {
      return false;
    }
    if (prev.status === 'EXPIRED') {
      return true;
    }
    if (prev.expiresAt) {
      return new Date(prev.expiresAt).getTime() < Date.now();
    }
    return false;
  });

  readonly isRevoked = computed(() => this.preview()?.status === 'REVOKED');
  readonly isAlreadyAccepted = computed(() => this.preview()?.status === 'ACCEPTED');

  readonly canAccept = computed(() => {
    const prev = this.preview();
    return (
      !!prev &&
      prev.status === 'PENDING' &&
      !this.isExpired() &&
      !this.isRevoked() &&
      !this.acceptSuccess()
    );
  });

  ngOnInit(): void {
    const tokenParam = this.route.snapshot.paramMap.get('token') || '';
    this.token.set(tokenParam);

    if (!tokenParam) {
      this.isLoading.set(false);
      this.previewError.set('Enlace de invitación inválido: no se proporcionó ningún token.');
      return;
    }

    // Ensure session initialized, then fetch preview
    this.authSession.ensureInitialized().subscribe({
      next: () => this.fetchPreview(tokenParam),
      error: () => this.fetchPreview(tokenParam),
    });
  }

  fetchPreview(token: string): void {
    this.isLoading.set(true);
    this.previewError.set(null);

    this.teamApi.getInvitationPreview(token).subscribe({
      next: (previewData) => {
        this.preview.set(previewData);
        this.isLoading.set(false);
      },
      error: (err: unknown) => {
        this.isLoading.set(false);
        if (err instanceof HttpErrorResponse) {
          if (err.status === 404) {
            this.previewError.set(
              'Esta invitación no existe o el enlace es incorrecto.'
            );
            return;
          }
          if (err.status === 410) {
            this.previewError.set('Esta invitación ha expirado.');
            return;
          }
        }
        const msg = getApiErrorMessage(
          err,
          'No se pudo cargar la información de la invitación.'
        );
        this.previewError.set(msg);
      },
    });
  }

  acceptInvitation(): void {
    const token = this.token();
    if (!token || !this.canAccept() || this.isAccepting()) {
      return;
    }

    this.isAccepting.set(true);
    this.acceptErrorMessage.set(null);

    this.teamApi.acceptInvitation(token).subscribe({
      next: (result) => {
        this.isAccepting.set(false);
        this.acceptSuccess.set(true);
        this.message.success('¡Invitación aceptada con éxito!');

        // Refresh business context/list so the newly joined business is discovered
        this.businessContext.bootstrap().subscribe({
          next: () => {
            // Select the joined business or route to dashboard
            if (result.businessId) {
              this.businessContext.selectBusiness(result.businessId).subscribe({
                next: () => this.router.navigate(['/dashboard']),
                error: () => this.router.navigate(['/dashboard']),
              });
            } else {
              this.router.navigate(['/dashboard']);
            }
          },
          error: () => {
            this.router.navigate(['/dashboard']);
          },
        });
      },
      error: (err: unknown) => {
        this.isAccepting.set(false);
        if (err instanceof HttpErrorResponse) {
          if (err.status === 409) {
            this.acceptErrorMessage.set('Esta invitación ya ha sido aceptada previamente.');
            return;
          }
          if (err.status === 410) {
            this.acceptErrorMessage.set('Esta invitación ha expirado.');
            return;
          }
          if (err.status === 403) {
            this.acceptErrorMessage.set(
              'No tienes permiso para aceptar esta invitación con la cuenta actual. Verifica que hayas iniciado sesión con el correo al que fue enviada la invitación.'
            );
            return;
          }
        }
        const msg = getApiErrorMessage(
          err,
          'Ocurrió un error al intentar aceptar la invitación. Intenta nuevamente.'
        );
        this.acceptErrorMessage.set(msg);
      },
    });
  }

  signOutAndSwitch(): void {
    this.authSession.signOut().subscribe(() => {
      this.router.navigate(['/login'], {
        queryParams: { returnUrl: this.returnUrl() },
      });
    });
  }
}
