import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

import { APP_CONFIG } from '../../../core/config/app-config.token';
import {
  InvitationAcceptResponseDto,
  InvitationAcceptResult,
  InvitationCreateRequestDto,
  InvitationCreateResult,
  InvitationPreview,
  InvitationPreviewResponseDto,
  MemberUpdateRequestDto,
  TeamInvitation,
  TeamInvitationResponseDto,
  TeamMember,
  TeamMemberResponseDto,
  mapInvitationAcceptResponse,
  mapInvitationPreviewResponse,
  mapTeamInvitationResponse,
  mapTeamMemberResponse,
} from './team-http.models';

/**
 * Data access service for team management and invitation workflows.
 * Owns HTTP communication with FastAPI endpoints and isolates wire contracts.
 */
@Injectable({
  providedIn: 'root',
})
export class TeamApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  private get baseUrl(): string {
    return this.config.apiBaseUrl;
  }

  /**
   * List all members of a business (safe identity, role, active status).
   * GET /api/v1/businesses/{business_id}/members
   */
  listMembers(businessId: string): Observable<readonly TeamMember[]> {
    const url = `${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/members`;
    return this.http
      .get<readonly TeamMemberResponseDto[]>(url)
      .pipe(map((dtos) => dtos.map(mapTeamMemberResponse)));
  }

  /**
   * Update member role (ADMIN <-> WORKER) or status (ACTIVE <-> INACTIVE).
   * PATCH /api/v1/businesses/{business_id}/members/{user_id}
   */
  updateMember(
    businessId: string,
    userId: string,
    update: MemberUpdateRequestDto
  ): Observable<TeamMember> {
    const url = `${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/members/${encodeURIComponent(userId)}`;
    return this.http
      .patch<TeamMemberResponseDto>(url, update)
      .pipe(map(mapTeamMemberResponse));
  }

  /**
   * List invitations for a business (pending, accepted, revoked, expired).
   * GET /api/v1/businesses/{business_id}/invitations
   */
  listInvitations(businessId: string): Observable<readonly TeamInvitation[]> {
    const url = `${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/invitations`;
    return this.http
      .get<readonly TeamInvitationResponseDto[]>(url)
      .pipe(map((dtos) => dtos.map(mapTeamInvitationResponse)));
  }

  /**
   * Create a new invitation for an email with role ADMIN or WORKER.
   * Returns created invitation and one-time URL / token.
   * POST /api/v1/businesses/{business_id}/invitations
   */
  createInvitation(
    businessId: string,
    payload: InvitationCreateRequestDto
  ): Observable<InvitationCreateResult> {
    const url = `${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/invitations`;
    return this.http
      .post<TeamInvitationResponseDto>(url, payload)
      .pipe(
        map((dto) => {
          const invitation = mapTeamInvitationResponse(dto);
          const token = dto.token || invitation.token || '';
          const origin = typeof window !== 'undefined' ? window.location.origin : '';
          const inviteUrl =
            invitation.inviteUrl ||
            dto.invite_url ||
            (token ? `${origin}/invite/${token}` : '');

          return {
            invitation,
            token,
            inviteUrl,
          };
        })
      );
  }

  /**
   * Revoke a pending invitation.
   * POST /api/v1/businesses/{business_id}/invitations/{invitation_id}/revoke
   */
  revokeInvitation(businessId: string, invitationId: string): Observable<TeamInvitation> {
    const url = `${this.baseUrl}/businesses/${encodeURIComponent(businessId)}/invitations/${encodeURIComponent(invitationId)}/revoke`;
    return this.http
      .post<TeamInvitationResponseDto>(url, {})
      .pipe(map(mapTeamInvitationResponse));
  }

  /**
   * Public preview of an invitation token (before authentication).
   * GET /api/v1/invitations/{token}
   */
  getInvitationPreview(token: string): Observable<InvitationPreview> {
    const url = `${this.baseUrl}/invitations/${encodeURIComponent(token)}`;
    return this.http
      .get<InvitationPreviewResponseDto>(url)
      .pipe(map(mapInvitationPreviewResponse));
  }

  /**
   * Authenticated user accepts the invitation token.
   * POST /api/v1/invitations/{token}/accept
   */
  acceptInvitation(token: string): Observable<InvitationAcceptResult> {
    const url = `${this.baseUrl}/invitations/${encodeURIComponent(token)}/accept`;
    return this.http
      .post<InvitationAcceptResponseDto>(url, {})
      .pipe(map(mapInvitationAcceptResponse));
  }
}
