import { BusinessRole } from '../../../core/business/current-business.model';

export type AssignableRole = 'ADMIN' | 'WORKER';
export type MemberStatus = 'ACTIVE' | 'INACTIVE';
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

/**
 * Backend wire DTO for team members: GET /api/v1/team/members
 * `id` is the membership id — the identifier to use for member updates,
 * never the underlying `user_id`.
 */
export interface TeamMemberResponseDto {
  readonly id: string;
  readonly user_id?: string;
  readonly email: string;
  readonly full_name?: string | null;
  readonly role: BusinessRole;
  readonly status: MemberStatus;
  readonly created_at?: string;
  readonly updated_at?: string;
}

/**
 * Clean frontend domain model for team members.
 * `id` is the membership id (used to address PATCH /api/v1/team/members/{membership_id}).
 */
export interface TeamMember {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly fullName: string | null;
  readonly role: BusinessRole;
  readonly status: MemberStatus;
  readonly createdAt: string;
  readonly updatedAt?: string;
}

/**
 * Backend wire DTO for invitations: GET / POST /api/v1/team/invitations
 */
export interface TeamInvitationResponseDto {
  readonly id: string;
  readonly business_id?: string;
  readonly business_name?: string;
  readonly email: string;
  readonly role: AssignableRole;
  readonly status: InvitationStatus;
  readonly token?: string;
  readonly invite_url?: string;
  readonly expires_at?: string;
  readonly created_at?: string;
}

/**
 * Clean frontend domain model for invitations.
 */
export interface TeamInvitation {
  readonly id: string;
  readonly businessId: string;
  readonly businessName?: string;
  readonly email: string;
  readonly role: AssignableRole;
  readonly status: InvitationStatus;
  readonly token?: string;
  readonly inviteUrl?: string;
  readonly expiresAt?: string;
  readonly createdAt: string;
}

/**
 * Wire DTO for POST /api/v1/team/invitations payload.
 */
export interface InvitationCreateRequestDto {
  readonly email: string;
  readonly role: AssignableRole;
}

/**
 * Domain result of creating an invitation.
 */
export interface InvitationCreateResult {
  readonly invitation: TeamInvitation;
  readonly token: string;
  readonly inviteUrl: string;
}

/**
 * Wire DTO for PATCH /api/v1/team/members/{membership_id}.
 */
export interface MemberUpdateRequestDto {
  readonly role?: AssignableRole;
  readonly status?: MemberStatus;
}

/**
 * Wire DTO for GET /api/v1/invitations/{token} public preview.
 */
export interface InvitationPreviewResponseDto {
  readonly business_name: string;
  readonly role: AssignableRole;
  readonly masked_email: string;
  readonly status: InvitationStatus;
  readonly expires_at?: string;
  readonly business_id?: string;
}

/**
 * Clean frontend domain model for invitation preview.
 */
export interface InvitationPreview {
  readonly businessName: string;
  readonly role: AssignableRole;
  readonly maskedEmail: string;
  readonly status: InvitationStatus;
  readonly expiresAt?: string;
  readonly businessId?: string;
}

/**
 * Wire DTO for POST /api/v1/invitations/{token}/accept response.
 */
export interface InvitationAcceptResponseDto {
  readonly business_id: string;
  readonly user_id?: string;
  readonly role?: BusinessRole;
  readonly status?: string;
}

/**
 * Clean frontend domain model for acceptance result.
 */
export interface InvitationAcceptResult {
  readonly businessId: string;
  readonly userId?: string;
  readonly role?: BusinessRole;
}

// ---------------------------------------------------------------------------
// Adapters / Mappings (isolated to shield UI from backend contract changes)
// ---------------------------------------------------------------------------

export function mapTeamMemberResponse(dto: TeamMemberResponseDto): TeamMember {
  return {
    id: dto.id,
    userId: dto.user_id || dto.id,
    email: dto.email,
    fullName: dto.full_name ?? null,
    role: dto.role,
    status: dto.status,
    createdAt: dto.created_at || '',
    updatedAt: dto.updated_at,
  };
}

export function mapTeamInvitationResponse(dto: TeamInvitationResponseDto): TeamInvitation {
  const token = dto.token || '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const inviteUrl = dto.invite_url || (token ? `${origin}/invite/${token}` : '');

  return {
    id: dto.id,
    businessId: dto.business_id || '',
    businessName: dto.business_name,
    email: dto.email,
    role: dto.role,
    status: dto.status,
    token: dto.token,
    inviteUrl: inviteUrl || undefined,
    expiresAt: dto.expires_at,
    createdAt: dto.created_at || '',
  };
}

export function mapInvitationPreviewResponse(dto: InvitationPreviewResponseDto): InvitationPreview {
  return {
    businessName: dto.business_name,
    role: dto.role,
    maskedEmail: dto.masked_email,
    status: dto.status,
    expiresAt: dto.expires_at,
    businessId: dto.business_id,
  };
}

export function mapInvitationAcceptResponse(dto: InvitationAcceptResponseDto): InvitationAcceptResult {
  return {
    businessId: dto.business_id,
    userId: dto.user_id,
    role: dto.role,
  };
}
