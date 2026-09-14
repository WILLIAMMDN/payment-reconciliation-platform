import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

import { TeamApiService } from './team-api.service';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';
import {
  InvitationPreviewResponseDto,
  TeamInvitationResponseDto,
  TeamMemberResponseDto,
} from './team-http.models';

describe('TeamApiService', () => {
  let service: TeamApiService;
  let httpMock: HttpTestingController;

  const mockConfig: AppConfig = {
    appName: 'Test App',
    appVersion: '1.0.0',
    environment: 'development',
    apiBaseUrl: '/api/v1',
    telemetryEnabled: false,
    devContext: {
      defaultBusinessId: 'biz-1',
      defaultUserId: 'user-1',
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        TeamApiService,
        { provide: APP_CONFIG, useValue: mockConfig },
      ],
    });

    service = TestBed.inject(TeamApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('listMembers sends GET request and maps members', () => {
    const rawMembers: TeamMemberResponseDto[] = [
      {
        id: 'mem-1',
        user_id: 'user-1',
        email: 'owner@example.com',
        full_name: 'Owner User',
        role: 'OWNER',
        status: 'ACTIVE',
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'mem-2',
        user_id: 'user-2',
        email: 'admin@example.com',
        full_name: null,
        role: 'ADMIN',
        status: 'ACTIVE',
        created_at: '2026-01-02T00:00:00Z',
      },
    ];

    service.listMembers('biz-123').subscribe((members) => {
      expect(members.length).toBe(2);
      expect(members[0].userId).toBe('user-1');
      expect(members[0].email).toBe('owner@example.com');
      expect(members[0].role).toBe('OWNER');
      expect(members[1].fullName).toBeNull();
      expect(members[1].role).toBe('ADMIN');
    });

    const req = httpMock.expectOne('/api/v1/businesses/biz-123/members');
    expect(req.request.method).toBe('GET');
    req.flush(rawMembers);
  });

  it('updateMember sends PATCH request with role or status', () => {
    const rawUpdated: TeamMemberResponseDto = {
      id: 'mem-2',
      user_id: 'user-2',
      email: 'admin@example.com',
      role: 'WORKER',
      status: 'ACTIVE',
    };

    service.updateMember('biz-123', 'user-2', { role: 'WORKER' }).subscribe((res) => {
      expect(res.role).toBe('WORKER');
      expect(res.userId).toBe('user-2');
    });

    const req = httpMock.expectOne('/api/v1/businesses/biz-123/members/user-2');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ role: 'WORKER' });
    req.flush(rawUpdated);
  });

  it('listInvitations sends GET request and maps invitations', () => {
    const rawInvites: TeamInvitationResponseDto[] = [
      {
        id: 'inv-1',
        business_id: 'biz-123',
        email: 'newbie@example.com',
        role: 'WORKER',
        status: 'PENDING',
        expires_at: '2026-09-20T00:00:00Z',
        created_at: '2026-09-13T00:00:00Z',
      },
    ];

    service.listInvitations('biz-123').subscribe((invites) => {
      expect(invites.length).toBe(1);
      expect(invites[0].id).toBe('inv-1');
      expect(invites[0].email).toBe('newbie@example.com');
      expect(invites[0].role).toBe('WORKER');
      expect(invites[0].status).toBe('PENDING');
    });

    const req = httpMock.expectOne('/api/v1/businesses/biz-123/invitations');
    expect(req.request.method).toBe('GET');
    req.flush(rawInvites);
  });

  it('createInvitation sends POST and constructs inviteUrl and token', () => {
    const rawCreated: TeamInvitationResponseDto = {
      id: 'inv-new',
      business_id: 'biz-123',
      email: 'collab@example.com',
      role: 'ADMIN',
      status: 'PENDING',
      token: 'tok-abc-123',
    };

    service
      .createInvitation('biz-123', { email: 'collab@example.com', role: 'ADMIN' })
      .subscribe((res) => {
        expect(res.invitation.id).toBe('inv-new');
        expect(res.token).toBe('tok-abc-123');
        expect(res.inviteUrl).toContain('/invite/tok-abc-123');
      });

    const req = httpMock.expectOne('/api/v1/businesses/biz-123/invitations');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'collab@example.com', role: 'ADMIN' });
    req.flush(rawCreated);
  });

  it('revokeInvitation sends POST to revoke endpoint', () => {
    const rawRevoked: TeamInvitationResponseDto = {
      id: 'inv-1',
      business_id: 'biz-123',
      email: 'worker@example.com',
      role: 'WORKER',
      status: 'REVOKED',
    };

    service.revokeInvitation('biz-123', 'inv-1').subscribe((res) => {
      expect(res.status).toBe('REVOKED');
    });

    const req = httpMock.expectOne('/api/v1/businesses/biz-123/invitations/inv-1/revoke');
    expect(req.request.method).toBe('POST');
    req.flush(rawRevoked);
  });

  it('getInvitationPreview sends GET request for public preview', () => {
    const rawPreview: InvitationPreviewResponseDto = {
      business_name: 'Bodega San Martín',
      role: 'ADMIN',
      masked_email: 'b***@ejemplo.com',
      status: 'PENDING',
      expires_at: '2026-09-20T00:00:00Z',
    };

    service.getInvitationPreview('preview-tok-99').subscribe((res) => {
      expect(res.businessName).toBe('Bodega San Martín');
      expect(res.role).toBe('ADMIN');
      expect(res.maskedEmail).toBe('b***@ejemplo.com');
      expect(res.status).toBe('PENDING');
    });

    const req = httpMock.expectOne('/api/v1/invitations/preview-tok-99');
    expect(req.request.method).toBe('GET');
    req.flush(rawPreview);
  });

  it('acceptInvitation sends POST to accept endpoint', () => {
    service.acceptInvitation('preview-tok-99').subscribe((res) => {
      expect(res.businessId).toBe('biz-accepted-1');
      expect(res.role).toBe('ADMIN');
    });

    const req = httpMock.expectOne('/api/v1/invitations/preview-tok-99/accept');
    expect(req.request.method).toBe('POST');
    req.flush({ business_id: 'biz-accepted-1', role: 'ADMIN' });
  });
});
