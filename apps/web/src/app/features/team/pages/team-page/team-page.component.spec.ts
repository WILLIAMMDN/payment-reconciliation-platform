import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { NzMessageService } from 'ng-zorro-antd/message';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  UserAddOutline,
  TeamOutline,
  MailOutline,
  UserOutline,
  CrownOutline,
  SafetyCertificateOutline,
  LockOutline,
  ArrowUpOutline,
  ArrowDownOutline,
  PauseCircleOutline,
  PlayCircleOutline,
  CloseOutline,
  WarningOutline,
  CopyOutline,
  CheckOutline,
  SendOutline,
  StopOutline,
  UsergroupDeleteOutline,
  ExclamationCircleOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';

import { TeamPageComponent } from './team-page.component';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { TeamApiService } from '../../data-access/team-api.service';
import {
  InvitationCreateResult,
  TeamInvitation,
  TeamMember,
} from '../../data-access/team-http.models';

describe('TeamPageComponent', () => {
  let component: TeamPageComponent;
  let fixture: ComponentFixture<TeamPageComponent>;

  const mockMembers: TeamMember[] = [
    {
      id: 'mem-1',
      userId: 'user-owner',
      email: 'owner@empresa.com',
      fullName: 'Dueño Principal',
      role: 'OWNER',
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'mem-2',
      userId: 'user-admin',
      email: 'admin@empresa.com',
      fullName: 'Admin Segundo',
      role: 'ADMIN',
      status: 'ACTIVE',
      createdAt: '2026-01-02T00:00:00Z',
    },
    {
      id: 'mem-3',
      userId: 'user-worker',
      email: 'cajero@empresa.com',
      fullName: null,
      role: 'WORKER',
      status: 'ACTIVE',
      createdAt: '2026-01-03T00:00:00Z',
    },
  ];

  const mockInvitations: TeamInvitation[] = [
    {
      id: 'inv-1',
      businessId: 'biz-1',
      email: 'pendiente@empresa.com',
      role: 'WORKER',
      status: 'PENDING',
      expiresAt: '2026-09-20T00:00:00Z',
      createdAt: '2026-09-13T00:00:00Z',
    },
    {
      id: 'inv-2',
      businessId: 'biz-1',
      email: 'aceptado@empresa.com',
      role: 'ADMIN',
      status: 'ACCEPTED',
      expiresAt: '2026-09-15T00:00:00Z',
      createdAt: '2026-09-08T00:00:00Z',
    },
    {
      id: 'inv-3',
      businessId: 'biz-1',
      email: 'revocado@empresa.com',
      role: 'WORKER',
      status: 'REVOKED',
      createdAt: '2026-09-05T00:00:00Z',
    },
  ];

  let mockTeamApi: {
    listMembers: ReturnType<typeof vi.fn>;
    listInvitations: ReturnType<typeof vi.fn>;
    updateMember: ReturnType<typeof vi.fn>;
    createInvitation: ReturnType<typeof vi.fn>;
    revokeInvitation: ReturnType<typeof vi.fn>;
  };

  let mockBusinessContext: {
    activeBusinessId: ReturnType<typeof vi.fn>;
    activeBusiness: ReturnType<typeof vi.fn>;
  };

  let mockMessage: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockTeamApi = {
      listMembers: vi.fn().mockReturnValue(of(mockMembers)),
      listInvitations: vi.fn().mockReturnValue(of(mockInvitations)),
      updateMember: vi.fn(),
      createInvitation: vi.fn(),
      revokeInvitation: vi.fn(),
    };

    mockBusinessContext = {
      activeBusinessId: vi.fn().mockReturnValue('biz-1'),
      activeBusiness: vi.fn().mockReturnValue({ id: 'biz-1', name: 'Mi Negocio' }),
    };

    mockMessage = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [TeamPageComponent],
      providers: [
        provideNoopAnimations(),
        provideNzIcons([
          UserAddOutline,
          TeamOutline,
          MailOutline,
          UserOutline,
          CrownOutline,
          SafetyCertificateOutline,
          LockOutline,
          ArrowUpOutline,
          ArrowDownOutline,
          PauseCircleOutline,
          PlayCircleOutline,
          CloseOutline,
          WarningOutline,
          CopyOutline,
          CheckOutline,
          SendOutline,
          StopOutline,
          UsergroupDeleteOutline,
          ExclamationCircleOutline,
          SyncOutline,
        ]),
        { provide: TeamApiService, useValue: mockTeamApi },
        { provide: BusinessContextService, useValue: mockBusinessContext },
        { provide: NzMessageService, useValue: mockMessage },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TeamPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders members list with safe identity, role, and active status', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="members-table"]')).toBeTruthy();

    const ownerRow = compiled.querySelector('[data-testid="member-row-mem-1"]');
    expect(ownerRow?.textContent).toContain('owner@empresa.com');
    expect(ownerRow?.textContent).toContain('Dueño Principal');
    expect(ownerRow?.textContent).toContain('Propietario (Protegido)');
    expect(ownerRow?.textContent).toContain('Activo');

    const adminRow = compiled.querySelector('[data-testid="member-row-mem-2"]');
    expect(adminRow?.textContent).toContain('admin@empresa.com');
    expect(adminRow?.textContent).toContain('Administrador');

    const workerRow = compiled.querySelector('[data-testid="member-row-mem-3"]');
    expect(workerRow?.textContent).toContain('cajero@empresa.com');
    expect(workerRow?.textContent).toContain('Cajero');
  });

  it('protects OWNER: does NOT render edit or deactivate buttons for OWNER', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const ownerRow = compiled.querySelector('[data-testid="member-row-mem-1"]');

    expect(ownerRow?.querySelector('[data-testid="btn-change-role-mem-1"]')).toBeNull();
    expect(ownerRow?.querySelector('[data-testid="btn-deactivate-mem-1"]')).toBeNull();
    expect(ownerRow?.textContent).toContain('Cuenta principal');
  });

  it('allows changing role between ADMIN and WORKER for non-owner', () => {
    const updatedWorker: TeamMember = {
      ...mockMembers[1],
      role: 'WORKER',
    };
    mockTeamApi.updateMember.mockReturnValue(of(updatedWorker));

    // Admin member mem-2 has button to become Cajero
    component.changeRole(mockMembers[1], 'WORKER');

    expect(mockTeamApi.updateMember).toHaveBeenCalledWith('biz-1', 'user-admin', { role: 'WORKER' });
    expect(mockMessage.success).toHaveBeenCalledWith(
      expect.stringContaining('Rol de admin@empresa.com actualizado a Cajero')
    );
    expect(component.members().find((m) => m.id === 'mem-2')?.role).toBe('WORKER');
  });

  it('requires confirmation before deactivating a member (destructive removal)', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    // Open confirmation modal
    component.openDeactivateModal(mockMembers[2]);
    fixture.detectChanges();

    expect(component.memberToDeactivate()).toEqual(mockMembers[2]);
    expect(compiled.querySelector('[data-testid="deactivate-confirm-modal"]')).toBeTruthy();

    const updatedInactive: TeamMember = {
      ...mockMembers[2],
      status: 'INACTIVE',
    };
    mockTeamApi.updateMember.mockReturnValue(of(updatedInactive));

    component.executeDeactivation();
    fixture.detectChanges();

    expect(mockTeamApi.updateMember).toHaveBeenCalledWith('biz-1', 'user-worker', { status: 'INACTIVE' });
    expect(component.memberToDeactivate()).toBeNull();
    expect(component.members().find((m) => m.id === 'mem-3')?.status).toBe('INACTIVE');
  });

  it('reactivates an inactive member directly', () => {
    const inactiveWorker: TeamMember = {
      ...mockMembers[2],
      status: 'INACTIVE',
    };
    component.members.set([mockMembers[0], mockMembers[1], inactiveWorker]);
    fixture.detectChanges();

    const reactivated: TeamMember = {
      ...inactiveWorker,
      status: 'ACTIVE',
    };
    mockTeamApi.updateMember.mockReturnValue(of(reactivated));

    component.reactivateMember(inactiveWorker);

    expect(mockTeamApi.updateMember).toHaveBeenCalledWith('biz-1', 'user-worker', { status: 'ACTIVE' });
    expect(component.members().find((m) => m.id === 'mem-3')?.status).toBe('ACTIVE');
  });

  it('opens invite modal, validates email, submits and displays one-time URL with warning', () => {
    const inviteResult: InvitationCreateResult = {
      invitation: {
        id: 'inv-new',
        businessId: 'biz-1',
        email: 'nuevo@empresa.com',
        role: 'ADMIN',
        status: 'PENDING',
        token: 'tok-xyz-789',
        inviteUrl: 'http://localhost/invite/tok-xyz-789',
        createdAt: '2026-09-13T00:00:00Z',
      },
      token: 'tok-xyz-789',
      inviteUrl: 'http://localhost/invite/tok-xyz-789',
    };
    mockTeamApi.createInvitation.mockReturnValue(of(inviteResult));

    component.openInviteModal();
    fixture.detectChanges();
    expect(component.isInviteModalOpen()).toBe(true);

    // Validation: invalid email
    component.inviteEmail.set('not-an-email');
    component.submitInvite();
    expect(component.inviteErrorMessage()).toContain('válido');
    expect(mockTeamApi.createInvitation).not.toHaveBeenCalled();

    // Valid email and role
    component.inviteEmail.set('nuevo@empresa.com');
    component.inviteRole.set('ADMIN');
    component.submitInvite();
    fixture.detectChanges();

    expect(mockTeamApi.createInvitation).toHaveBeenCalledWith('biz-1', {
      email: 'nuevo@empresa.com',
      role: 'ADMIN',
    });
    expect(component.createdInviteResult()).toEqual(inviteResult);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="one-time-warning"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="one-time-invite-url"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="btn-copy-invite-url"]')).toBeTruthy();
  });

  it('renders invitations list and allows revoking ONLY pending invitations', () => {
    component.setTab('invitations');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invitations-table"]')).toBeTruthy();

    // Pending invitation inv-1 has revoke button
    const revokePendingBtn = compiled.querySelector('[data-testid="btn-revoke-invite-inv-1"]');
    expect(revokePendingBtn).toBeTruthy();

    // Accepted invitation inv-2 does NOT have revoke button
    const revokeAcceptedBtn = compiled.querySelector('[data-testid="btn-revoke-invite-inv-2"]');
    expect(revokeAcceptedBtn).toBeNull();

    // Revoking pending
    const revokedInv: TeamInvitation = {
      ...mockInvitations[0],
      status: 'REVOKED',
    };
    mockTeamApi.revokeInvitation.mockReturnValue(of(revokedInv));

    component.openRevokeModal(mockInvitations[0]);
    expect(component.invitationToRevoke()).toEqual(mockInvitations[0]);

    component.executeRevoke();
    expect(mockTeamApi.revokeInvitation).toHaveBeenCalledWith('biz-1', 'inv-1');
    expect(component.invitations().find((i) => i.id === 'inv-1')?.status).toBe('REVOKED');
  });
});
