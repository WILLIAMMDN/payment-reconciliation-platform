import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { NzMessageService } from 'ng-zorro-antd/message';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  TeamOutline,
  SyncOutline,
  ExclamationCircleOutline,
  SafetyCertificateOutline,
  UserOutline,
  StopOutline,
  ClockCircleOutline,
  CheckCircleOutline,
  UnlockOutline,
  UserAddOutline,
  CheckOutline,
} from '@ant-design/icons-angular/icons';
import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';

import { InviteAcceptanceComponent } from './invite-acceptance.component';
import { AuthSessionService } from '../../../../core/auth/auth-session.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { TeamApiService } from '../../data-access/team-api.service';
import { InvitationPreview } from '../../data-access/team-http.models';

describe('InviteAcceptanceComponent', () => {
  let component: InviteAcceptanceComponent;
  let fixture: ComponentFixture<InviteAcceptanceComponent>;
  let router: Router;

  const validPreview: InvitationPreview = {
    businessName: 'Distribuidora Los Andes',
    role: 'ADMIN',
    maskedEmail: 'j***@correo.com',
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  };

  let mockTeamApi: {
    getInvitationPreview: ReturnType<typeof vi.fn>;
    acceptInvitation: ReturnType<typeof vi.fn>;
  };

  let mockAuthSession: {
    ensureInitialized: ReturnType<typeof vi.fn>;
    isAuthenticated: typeof isAuthSignal;
    user: typeof userSignal;
    signOut: ReturnType<typeof vi.fn>;
  };

  let mockBusinessContext: {
    bootstrap: ReturnType<typeof vi.fn>;
    selectBusiness: ReturnType<typeof vi.fn>;
  };

  let mockMessage: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
  };

  const isAuthSignal = signal<boolean>(false);
  const userSignal = signal<{ id: string; email: string | null } | null>(null);

  beforeEach(async () => {
    isAuthSignal.set(false);
    userSignal.set(null);

    mockTeamApi = {
      getInvitationPreview: vi.fn().mockReturnValue(of(validPreview)),
      acceptInvitation: vi.fn().mockReturnValue(of({ businessId: 'biz-joined-1', role: 'ADMIN' })),
    };

    mockAuthSession = {
      ensureInitialized: vi.fn().mockReturnValue(of('unauthenticated')),
      isAuthenticated: isAuthSignal,
      user: userSignal,
      signOut: vi.fn().mockReturnValue(of(undefined)),
    };

    mockBusinessContext = {
      bootstrap: vi.fn().mockReturnValue(of(null)),
      selectBusiness: vi.fn().mockReturnValue(of(null)),
    };

    mockMessage = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [InviteAcceptanceComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        provideNzIcons([
          TeamOutline,
          SyncOutline,
          ExclamationCircleOutline,
          SafetyCertificateOutline,
          UserOutline,
          StopOutline,
          ClockCircleOutline,
          CheckCircleOutline,
          UnlockOutline,
          UserAddOutline,
          CheckOutline,
        ]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: {
                get: (key: string) => (key === 'token' ? 'token-abc-123' : null),
              },
            },
          },
        },
        { provide: TeamApiService, useValue: mockTeamApi },
        { provide: AuthSessionService, useValue: mockAuthSession },
        { provide: BusinessContextService, useValue: mockBusinessContext },
        { provide: NzMessageService, useValue: mockMessage },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(InviteAcceptanceComponent);
    component = fixture.componentInstance;
  });

  it('fetches and renders public preview before authentication', () => {
    fixture.detectChanges();

    expect(mockTeamApi.getInvitationPreview).toHaveBeenCalledWith('token-abc-123');

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invite-business-name"]')?.textContent).toContain(
      'Distribuidora Los Andes',
    );
    expect(compiled.querySelector('[data-testid="invite-role"]')?.textContent).toContain(
      'Administrador',
    );
    expect(compiled.querySelector('[data-testid="invite-masked-email"]')?.textContent).toContain(
      'j***@correo.com',
    );
  });

  it('renders login and create-account links preserving returnUrl when unauthenticated', () => {
    isAuthSignal.set(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="unauth-box"]')).toBeTruthy();

    const loginLink = compiled.querySelector(
      '[data-testid="btn-login-with-return"]',
    ) as HTMLAnchorElement;
    expect(loginLink).toBeTruthy();
    expect(loginLink.getAttribute('href')).toContain('/login');
    expect(loginLink.getAttribute('href')).toContain('returnUrl=%2Finvite%2Ftoken-abc-123');

    const registerLink = compiled.querySelector(
      '[data-testid="btn-register-with-return"]',
    ) as HTMLAnchorElement;
    expect(registerLink).toBeTruthy();
    expect(registerLink.getAttribute('href')).toContain('/login');
    expect(registerLink.getAttribute('href')).toContain('mode=signup');
    expect(registerLink.getAttribute('href')).toContain('returnUrl=%2Finvite%2Ftoken-abc-123');
  });

  it('renders accept CTA when authenticated and executes acceptance successfully', () => {
    isAuthSignal.set(true);
    userSignal.set({ id: 'user-juan', email: 'juan@correo.com' });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="auth-accept-box"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="current-user-email"]')?.textContent).toContain(
      'juan@correo.com',
    );

    const acceptBtn = compiled.querySelector(
      '[data-testid="btn-accept-invite"]',
    ) as HTMLButtonElement;
    expect(acceptBtn).toBeTruthy();

    component.acceptInvitation();

    expect(mockTeamApi.acceptInvitation).toHaveBeenCalledWith('token-abc-123');
    expect(mockMessage.success).toHaveBeenCalledWith(
      expect.stringContaining('¡Invitación aceptada con éxito!'),
    );
    expect(mockBusinessContext.bootstrap).toHaveBeenCalled();
    expect(mockBusinessContext.selectBusiness).toHaveBeenCalledWith('biz-joined-1');
    expect(router.navigate).toHaveBeenCalledWith(['/dashboard']);
  });

  it('renders expired banner when preview reports status EXPIRED', () => {
    mockTeamApi.getInvitationPreview.mockReturnValue(
      of({
        ...validPreview,
        status: 'EXPIRED',
      }),
    );
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invite-expired-banner"]')).toBeTruthy();
    expect(component.canAccept()).toBe(false);
  });

  it('renders revoked banner when preview reports status REVOKED', () => {
    mockTeamApi.getInvitationPreview.mockReturnValue(
      of({
        ...validPreview,
        status: 'REVOKED',
      }),
    );
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invite-revoked-banner"]')).toBeTruthy();
    expect(component.canAccept()).toBe(false);
  });

  it('renders already accepted banner when preview reports status ACCEPTED', () => {
    mockTeamApi.getInvitationPreview.mockReturnValue(
      of({
        ...validPreview,
        status: 'ACCEPTED',
        expiresAt: '2026-09-01T12:00:00Z',
      }),
    );
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invite-already-accepted-banner"]')).toBeTruthy();
    expect(component.canAccept()).toBe(false);
  });

  it('handles 404 error when preview token is not found', () => {
    mockTeamApi.getInvitationPreview.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found' })),
    );
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invite-preview-error"]')).toBeTruthy();
    expect(component.previewError()).toContain('no existe');
  });

  it('handles 403 wrong-account or 409 already accepted safely on accept error', () => {
    isAuthSignal.set(true);
    userSignal.set({ id: 'user-wrong', email: 'otro@correo.com' });
    fixture.detectChanges();

    mockTeamApi.acceptInvitation.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 403, statusText: 'Forbidden' })),
    );

    component.acceptInvitation();
    fixture.detectChanges();

    expect(component.acceptErrorMessage()).toContain(
      'No tienes permiso para aceptar esta invitación con la cuenta actual',
    );

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="invite-accept-error"]')).toBeTruthy();
  });
});
