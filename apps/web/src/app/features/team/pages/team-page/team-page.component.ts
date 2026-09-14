import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { BusinessContextService } from '../../../../core/business/business-context.service';
import { TeamApiService } from '../../data-access/team-api.service';
import {
  AssignableRole,
  InvitationCreateResult,
  TeamInvitation,
  TeamMember,
} from '../../data-access/team-http.models';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';

@Component({
  selector: 'app-team-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './team-page.component.html',
  styleUrl: './team-page.component.css',
})
export class TeamPageComponent implements OnInit {
  private readonly businessContext = inject(BusinessContextService);
  private readonly teamApi = inject(TeamApiService);
  private readonly message = inject(NzMessageService);

  readonly activeBusiness = this.businessContext.activeBusiness;
  readonly activeBusinessId = this.businessContext.activeBusinessId;

  // View tabs
  readonly activeTab = signal<'members' | 'invitations'>('members');

  // Main data state
  readonly members = signal<readonly TeamMember[]>([]);
  readonly invitations = signal<readonly TeamInvitation[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Invite Modal State
  readonly isInviteModalOpen = signal<boolean>(false);
  readonly inviteEmail = signal<string>('');
  readonly inviteRole = signal<AssignableRole>('WORKER');
  readonly isCreatingInvite = signal<boolean>(false);
  readonly inviteErrorMessage = signal<string | null>(null);
  readonly createdInviteResult = signal<InvitationCreateResult | null>(null);
  readonly copyFeedback = signal<boolean>(false);

  // Deactivate Member Confirmation Modal
  readonly memberToDeactivate = signal<TeamMember | null>(null);
  readonly isDeactivating = signal<boolean>(false);

  // Revoke Invitation Confirmation Modal
  readonly invitationToRevoke = signal<TeamInvitation | null>(null);
  readonly isRevoking = signal<boolean>(false);

  // Row update in progress
  readonly updatingMemberId = signal<string | null>(null);

  // Counts
  readonly membersCount = computed(() => this.members().length);
  readonly invitationsCount = computed(() => this.invitations().length);
  readonly pendingInvitationsCount = computed(
    () => this.invitations().filter((i) => i.status === 'PENDING').length
  );

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    const businessId = this.activeBusinessId();
    if (!businessId) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.teamApi.listMembers(businessId).subscribe({
      next: (members) => {
        this.members.set(members);
        this.isLoading.set(false);
      },
      error: (err: unknown) => {
        const msg = getApiErrorMessage(err, 'Error al cargar miembros del equipo.');
        this.errorMessage.set(msg);
        this.isLoading.set(false);
      },
    });

    this.loadInvitations(businessId);
  }

  loadInvitations(businessId?: string): void {
    const bizId = businessId || this.activeBusinessId();
    if (!bizId) {
      return;
    }

    this.teamApi.listInvitations(bizId).subscribe({
      next: (invitations) => {
        this.invitations.set(invitations);
      },
      error: () => {
        // Silently preserve members if invitations fail or handle gracefully
      },
    });
  }

  setTab(tab: 'members' | 'invitations'): void {
    this.activeTab.set(tab);
  }

  // -------------------------------------------------------------------------
  // Invite Member UX
  // -------------------------------------------------------------------------

  openInviteModal(): void {
    this.inviteEmail.set('');
    this.inviteRole.set('WORKER');
    this.inviteErrorMessage.set(null);
    this.createdInviteResult.set(null);
    this.copyFeedback.set(false);
    this.isInviteModalOpen.set(true);
  }

  closeInviteModal(): void {
    const wasCreated = !!this.createdInviteResult();
    this.isInviteModalOpen.set(false);
    this.createdInviteResult.set(null);
    this.inviteErrorMessage.set(null);
    this.copyFeedback.set(false);

    if (wasCreated) {
      this.loadInvitations();
    }
  }

  submitInvite(): void {
    const email = this.inviteEmail().trim();
    if (!email || !email.includes('@')) {
      this.inviteErrorMessage.set('Ingresa un correo electrónico válido.');
      return;
    }

    const businessId = this.activeBusinessId();
    if (!businessId) {
      this.inviteErrorMessage.set('No hay un negocio activo seleccionado.');
      return;
    }

    this.isCreatingInvite.set(true);
    this.inviteErrorMessage.set(null);

    this.teamApi
      .createInvitation(businessId, { email, role: this.inviteRole() })
      .subscribe({
        next: (result) => {
          this.isCreatingInvite.set(false);
          this.createdInviteResult.set(result);
          this.message.success('Invitación generada con éxito.');
          this.loadInvitations(businessId);
        },
        error: (err: unknown) => {
          this.isCreatingInvite.set(false);
          const msg = getApiErrorMessage(err, 'No se pudo generar la invitación.');
          this.inviteErrorMessage.set(msg);
        },
      });
  }

  async copyInviteLink(): Promise<void> {
    const result = this.createdInviteResult();
    if (!result) {
      return;
    }

    const urlToCopy = result.inviteUrl || result.token;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(urlToCopy);
      }
      this.copyFeedback.set(true);
      this.message.success('Enlace de invitación copiado al portapapeles.');
      setTimeout(() => this.copyFeedback.set(false), 3000);
    } catch {
      this.message.warning('No se pudo copiar automáticamente. Por favor selecciónalo y cópialo manualmente.');
    }
  }

  // -------------------------------------------------------------------------
  // Member Actions: ADMIN <-> WORKER & ACTIVE <-> INACTIVE
  // -------------------------------------------------------------------------

  changeRole(member: TeamMember, newRole: AssignableRole): void {
    if (member.role === 'OWNER') {
      return;
    }

    const businessId = this.activeBusinessId();
    if (!businessId) {
      return;
    }

    this.updatingMemberId.set(member.id);
    this.teamApi
      .updateMember(businessId, member.userId, { role: newRole })
      .subscribe({
        next: (updated) => {
          this.updatingMemberId.set(null);
          this.members.update((list) =>
            list.map((m) => (m.id === member.id ? updated : m))
          );
          const roleLabel = newRole === 'ADMIN' ? 'Administrador' : 'Cajero';
          this.message.success(`Rol de ${member.email} actualizado a ${roleLabel}.`);
        },
        error: (err: unknown) => {
          this.updatingMemberId.set(null);
          const msg = getApiErrorMessage(err, 'No se pudo actualizar el rol.');
          this.message.error(msg);
        },
      });
  }

  openDeactivateModal(member: TeamMember): void {
    if (member.role === 'OWNER') {
      return;
    }
    this.memberToDeactivate.set(member);
  }

  closeDeactivateModal(): void {
    this.memberToDeactivate.set(null);
    this.isDeactivating.set(false);
  }

  executeDeactivation(): void {
    const member = this.memberToDeactivate();
    const businessId = this.activeBusinessId();
    if (!member || !businessId || member.role === 'OWNER') {
      return;
    }

    this.isDeactivating.set(true);
    this.teamApi
      .updateMember(businessId, member.userId, { status: 'INACTIVE' })
      .subscribe({
        next: (updated) => {
          this.isDeactivating.set(false);
          this.members.update((list) =>
            list.map((m) => (m.id === member.id ? updated : m))
          );
          this.closeDeactivateModal();
          this.message.success(`Acceso de ${member.email} desactivado.`);
        },
        error: (err: unknown) => {
          this.isDeactivating.set(false);
          const msg = getApiErrorMessage(err, 'No se pudo desactivar al miembro.');
          this.message.error(msg);
        },
      });
  }

  reactivateMember(member: TeamMember): void {
    if (member.role === 'OWNER') {
      return;
    }

    const businessId = this.activeBusinessId();
    if (!businessId) {
      return;
    }

    this.updatingMemberId.set(member.id);
    this.teamApi
      .updateMember(businessId, member.userId, { status: 'ACTIVE' })
      .subscribe({
        next: (updated) => {
          this.updatingMemberId.set(null);
          this.members.update((list) =>
            list.map((m) => (m.id === member.id ? updated : m))
          );
          this.message.success(`Acceso de ${member.email} reactivado.`);
        },
        error: (err: unknown) => {
          this.updatingMemberId.set(null);
          const msg = getApiErrorMessage(err, 'No se pudo reactivar al miembro.');
          this.message.error(msg);
        },
      });
  }

  // -------------------------------------------------------------------------
  // Invitation Revocation
  // -------------------------------------------------------------------------

  openRevokeModal(invitation: TeamInvitation): void {
    if (invitation.status !== 'PENDING') {
      return;
    }
    this.invitationToRevoke.set(invitation);
  }

  closeRevokeModal(): void {
    this.invitationToRevoke.set(null);
    this.isRevoking.set(false);
  }

  executeRevoke(): void {
    const invitation = this.invitationToRevoke();
    const businessId = this.activeBusinessId();
    if (!invitation || !businessId) {
      return;
    }

    this.isRevoking.set(true);
    this.teamApi.revokeInvitation(businessId, invitation.id).subscribe({
      next: (revoked) => {
        this.isRevoking.set(false);
        this.invitations.update((list) =>
          list.map((inv) => (inv.id === invitation.id ? revoked : inv))
        );
        this.closeRevokeModal();
        this.message.success(`Invitación para ${invitation.email} revocada.`);
      },
      error: (err: unknown) => {
        this.isRevoking.set(false);
        const msg = getApiErrorMessage(err, 'No se pudo revocar la invitación.');
        this.message.error(msg);
      },
    });
  }
}
