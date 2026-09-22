import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { of } from 'rxjs';
import { Component, signal } from '@angular/core';
import {
  DashboardOutline,
  MenuOutline,
  CloseOutline,
  ShoppingCartOutline,
  CreditCardOutline,
  WalletOutline,
  BarChartOutline,
  SyncOutline,
  CheckCircleOutline,
  ExclamationCircleOutline,
  WifiOutline,
  DisconnectOutline,
  CloudSyncOutline,
  ReloadOutline,
  PlusOutline,
  CheckOutline,
  PlusCircleOutline,
  ShopOutline,
  TeamOutline,
  AppstoreOutline,
  SettingOutline,
  ScanOutline,
  ArrowRightOutline,
  UnlockOutline,
  UserOutline,
} from '@ant-design/icons-angular/icons';

import { ShellComponent } from './shell.component';
import { BusinessContextService } from '../../core/business/business-context.service';
import {
  BusinessOperatingMode,
  BusinessRole,
  BusinessWorkflowMode,
  CurrentBusiness,
  Permission,
  UserBusiness,
} from '../../core/business/current-business.model';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { PwaUpdateService } from '../../core/pwa/pwa-update.service';
import { BootstrapStatus } from '../../core/business/active-business-state.service';
import { AuthSessionService } from '../../core/auth/auth-session.service';

@Component({ standalone: true, template: '' })
class LoginTestComponent {}

describe('ShellComponent', () => {
  let component: ShellComponent;
  let fixture: ComponentFixture<ShellComponent>;
  let connectivityService: ConnectivityService;
  let pwaUpdateService: PwaUpdateService;

  // Reactive signals for mock business context
  const mockBootstrapStatus = signal<BootstrapStatus>('ready');
  const mockActiveBusiness = signal<CurrentBusiness | null>(null);
  const mockActiveBusinessId = signal<string | null>('biz-1');
  const mockBusinessDisplayName = signal<string>('Bodega San José');
  const mockRole = signal<BusinessRole | null>('OWNER');
  const mockOperatingMode = signal<BusinessOperatingMode | null>('SOLO');
  const mockWorkflowMode = signal<BusinessWorkflowMode>('FULL');
  const mockIsFullMode = signal<boolean>(true);
  const mockIsDigitalOnlyMode = signal<boolean>(false);
  const mockIsSoloMode = signal<boolean>(true);
  const mockIsTeamMode = signal<boolean>(false);
  const mockErrorMessage = signal<string | null>(null);
  const mockAvailableBusinesses = signal<readonly UserBusiness[]>([]);
  const mockPermissions = signal<readonly Permission[]>([]);

  const mockBusinessService = {
    bootstrapStatus: mockBootstrapStatus,
    activeBusiness: mockActiveBusiness,
    activeBusinessId: mockActiveBusinessId,
    businessDisplayName: mockBusinessDisplayName,
    role: mockRole,
    operatingMode: mockOperatingMode,
    workflowMode: mockWorkflowMode,
    isFullMode: mockIsFullMode,
    isDigitalOnlyMode: mockIsDigitalOnlyMode,
    isSoloMode: mockIsSoloMode,
    isTeamMode: mockIsTeamMode,
    errorMessage: mockErrorMessage,
    availableBusinesses: mockAvailableBusinesses,
    permissions: mockPermissions,
    hasPermission: vi.fn((p: Permission) => mockPermissions().includes(p)),
    bootstrap: vi.fn().mockReturnValue(of(null)),
    openBusinessSelector: vi.fn(),
    startOnboarding: vi.fn(),
  };

  const mockAuthSession = {
    isAuthenticated: signal(true),
    signOut: vi.fn().mockReturnValue(of(void 0)),
  };

  const defaultOwnerBusiness: CurrentBusiness = {
    id: 'biz-1',
    name: 'Bodega San José',
    currency: 'PEN',
    timezone: 'America/Lima',
    operating_mode: 'SOLO',
    workflow_mode: 'FULL',
    role: 'OWNER',
    permissions: [
      'create_branch',
      'view_branch',
      'create_register',
      'view_register',
      'open_shift',
      'view_shift',
      'view_sale',
      'view_payment',
      'create_sale',
      'create_cash_payment',
      'create_digital_payment',
      'create_payment_evidence',
      'review_payment_evidence',
      'create_cash_movement',
      'reverse_cash_movement',
      'declare_observed_cash',
      'close_shift',
      'view_financial_audit',
    ],
    created_at: '2026-09-04T01:04:07Z',
    updated_at: '2026-09-04T01:04:07Z',
  };

  beforeEach(async () => {
    // Reset signals to default ready OWNER state
    mockBootstrapStatus.set('ready');
    mockActiveBusiness.set(defaultOwnerBusiness);
    mockActiveBusinessId.set('biz-1');
    mockBusinessDisplayName.set('Bodega San José');
    mockRole.set('OWNER');
    mockOperatingMode.set('SOLO');
    mockIsSoloMode.set(true);
    mockIsTeamMode.set(false);
    mockErrorMessage.set(null);
    mockAvailableBusinesses.set([]);
    mockPermissions.set(defaultOwnerBusiness.permissions);
    mockWorkflowMode.set('FULL');
    mockIsFullMode.set(true);
    mockIsDigitalOnlyMode.set(false);
    mockAuthSession.isAuthenticated.set(true);
    mockAuthSession.signOut.mockClear();

    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideRouter([{ path: 'login', component: LoginTestComponent }]),
        provideAnimationsAsync(),
        provideNzIcons([
          DashboardOutline,
          MenuOutline,
          CloseOutline,
          ShoppingCartOutline,
          CreditCardOutline,
          WalletOutline,
          BarChartOutline,
          SyncOutline,
          CheckCircleOutline,
          ExclamationCircleOutline,
          WifiOutline,
          DisconnectOutline,
          CloudSyncOutline,
          ReloadOutline,
          PlusOutline,
          CheckOutline,
          PlusCircleOutline,
          ShopOutline,
          TeamOutline,
          AppstoreOutline,
          SettingOutline,
          ScanOutline,
          ArrowRightOutline,
          UnlockOutline,
          UserOutline,
        ]),
        { provide: BusinessContextService, useValue: mockBusinessService },
        { provide: AuthSessionService, useValue: mockAuthSession },
      ],
    }).compileComponents();

    connectivityService = TestBed.inject(ConnectivityService);
    connectivityService.setMockOnline(true);
    pwaUpdateService = TestBed.inject(PwaUpdateService);

    fixture = TestBed.createComponent(ShellComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the shell component', () => {
    expect(component).toBeTruthy();
  });

  describe('Bootstrap Loading & Error States', () => {
    it('should display loading state without flashing wrong navigation when bootstrapStatus is loading', () => {
      mockBootstrapStatus.set('loading');
      mockBusinessDisplayName.set('Cargando negocio…');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="shell-loading"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="business-name"]')?.textContent?.trim()).toBe(
        'Cargando negocio…',
      );
      expect(el.querySelector('[data-testid="shell-ready"]')).toBeNull();
    });

    it('should display error card with retry when bootstrapStatus is error', () => {
      mockBootstrapStatus.set('error');
      mockErrorMessage.set('Error al conectar con el servidor');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="shell-error"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="business-name"]')?.textContent?.trim()).toBe(
        'Mi Negocio',
      );
      expect(el.querySelector('.error-dialog-msg')?.textContent).toContain(
        'Error al conectar con el servidor',
      );

      const retryBtn = el.querySelector('[data-testid="btn-retry-bootstrap"]') as HTMLButtonElement;
      expect(retryBtn).not.toBeNull();
      retryBtn.click();
      expect(mockBusinessService.bootstrap).toHaveBeenCalled();
    });

    it('should render onboarding component when bootstrapStatus is onboarding', () => {
      mockBootstrapStatus.set('onboarding');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('app-business-onboarding')).not.toBeNull();
      expect(el.querySelector('[data-testid="shell-ready"]')).toBeNull();
    });

    it('should render business selector when bootstrapStatus is selection', () => {
      mockBootstrapStatus.set('selection');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('app-business-selector')).not.toBeNull();
      expect(el.querySelector('[data-testid="shell-ready"]')).toBeNull();
    });
  });

  describe('Ready State & Accessibility Landmarks', () => {
    it('should render semantic landmarks: header, aside, main, skip link and mobile bottom nav', () => {
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('header.app-header')).not.toBeNull();
      expect(el.querySelector('aside.desktop-sidebar')).not.toBeNull();
      expect(el.querySelector('main#main-content')).not.toBeNull();
      expect(el.querySelector('nav[data-testid="mobile-bottom-nav"]')).not.toBeNull();

      const skipLink = el.querySelector('a.skip-link');
      expect(skipLink).not.toBeNull();
      expect(skipLink?.getAttribute('href')).toBe('#main-content');
    });

    it('should display the business name in the header and neutral operational context in the sidebar', () => {
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="business-name"]')?.textContent?.trim()).toBe(
        'Bodega San José',
      );
      expect(el.querySelector('.brand-title')?.textContent?.trim()).toBe('Operaciones');
      expect(el.querySelector('.brand-subtitle')?.textContent?.trim()).toBe('Ventas, pagos y caja');
      expect(el.querySelector('.sidebar-header')?.textContent).not.toMatch(/\b(?:RP|Recon)\b/);
      expect(el.querySelector('.header-context')?.textContent).toContain('Dueño');
    });

    it('should render mobile bottom navigation with thumb CTA for Nueva venta', () => {
      const el = fixture.nativeElement as HTMLElement;
      const bottomNav = el.querySelector('[data-testid="mobile-bottom-nav"]');
      expect(bottomNav).not.toBeNull();

      expect(el.querySelector('[data-testid="bottom-nav-inicio"]')).not.toBeNull();
      const nuevaVentaBtn = el.querySelector('[data-testid="bottom-nav-nueva-venta"]');
      expect(nuevaVentaBtn).not.toBeNull();
      expect(nuevaVentaBtn?.querySelector('.thumb-cta-button')).not.toBeNull();
      expect(el.querySelector('[data-testid="bottom-nav-caja"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="bottom-nav-mas"]')).not.toBeNull();
    });

    it('should toggle mobile drawer when "Más" is clicked and close on escape key', () => {
      expect(component.isMobileDrawerOpen()).toBe(false);

      component.toggleMobileDrawer();
      fixture.detectChanges();
      expect(component.isMobileDrawerOpen()).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(component.isMobileDrawerOpen()).toBe(false);
    });

    it('shows Mi perfil to every authenticated user without a business permission', async () => {
      mockPermissions.set([]);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="link-profile-desktop"]')).not.toBeNull();

      component.toggleMobileDrawer();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(document.querySelector('[data-testid="drawer-link-profile"]')).not.toBeNull();
      expect(document.querySelector('[data-testid="drawer-section-account"]')).not.toBeNull();
    });

    it('keeps logout working from the account section', async () => {
      component.toggleMobileDrawer();
      fixture.detectChanges();
      await fixture.whenStable();

      const button = document.querySelector(
        '[data-testid="drawer-btn-sign-out"]',
      ) as HTMLButtonElement;
      button.click();

      expect(mockAuthSession.signOut).toHaveBeenCalledOnce();
    });
  });

  describe('Role-Aware Navigation & Capability Enforcement', () => {
    it('SOLO OWNER: renders Solo and Dueño badges and provides access to operational routes and reports', () => {
      mockOperatingMode.set('SOLO');
      mockRole.set('OWNER');
      fixture.detectChanges();

      expect(component.roleBadgeText()).toBe('Dueño');
      expect(component.modeBadgeText()).toBe('Solo');
      expect(component.canViewReports()).toBe(true);

      const navLabels = component.desktopNavItems().map((i) => i.label);
      expect(navLabels).toContain('Inicio');
      expect(navLabels).toContain('Nueva venta');
      expect(navLabels).toContain('Ventas');
      expect(navLabels).toContain('Pagos');
      expect(navLabels).toContain('Caja');
      expect(navLabels).toContain('Reportes');
    });

    it('TEAM WORKER: hides management/reports navigation but preserves daily operational capabilities', () => {
      mockOperatingMode.set('TEAM');
      mockRole.set('WORKER');
      // Worker lacks view_financial_audit per canonical RBAC matrix
      mockPermissions.set([
        'view_branch',
        'view_register',
        'open_shift',
        'view_shift',
        'view_sale',
        'view_payment',
        'create_sale',
        'create_cash_payment',
        'create_digital_payment',
        'create_payment_evidence',
        'review_payment_evidence',
        'create_cash_movement',
        'declare_observed_cash',
        'close_shift',
      ]);
      fixture.detectChanges();

      expect(component.roleBadgeText()).toBe('Cajero');
      expect(component.modeBadgeText()).toBe('Equipo');

      // Capabilities
      expect(component.canCreateSale()).toBe(true);
      expect(component.canOperateCash()).toBe(true);
      expect(component.canCloseShift()).toBe(true);
      expect(component.canViewReports()).toBe(false);

      // Reportes must NOT be present in desktop sidebar for WORKER
      const navLabels = component.desktopNavItems().map((i) => i.label);
      expect(navLabels).not.toContain('Reportes');
      expect(navLabels).toContain('Inicio');
      expect(navLabels).toContain('Nueva venta');
      expect(navLabels).toContain('Ventas');
      expect(navLabels).toContain('Pagos');
      expect(navLabels).toContain('Caja');
    });

    it('TEAM ADMIN: retains operational access and includes Reportes management navigation', () => {
      mockOperatingMode.set('TEAM');
      mockRole.set('ADMIN');
      mockPermissions.set(defaultOwnerBusiness.permissions);
      fixture.detectChanges();

      expect(component.roleBadgeText()).toBe('Admin');
      expect(component.modeBadgeText()).toBe('Equipo');
      expect(component.canViewReports()).toBe(true);

      const navLabels = component.desktopNavItems().map((i) => i.label);
      expect(navLabels).toContain('Reportes');
    });
  });

  describe('Connectivity and PWA Updates Display', () => {
    it('should render online status badge when online and hide offline banner', () => {
      connectivityService.setMockOnline(true);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const badge = el.querySelector('[data-testid="network-status-badge"]');
      expect(badge?.textContent?.trim()).toContain('En línea');
      expect(el.querySelector('[data-testid="offline-banner"]')).toBeNull();
    });

    it('should render offline badge and discreet offline strip when offline', () => {
      connectivityService.setMockOnline(false);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const badge = el.querySelector('[data-testid="network-status-badge"]');
      expect(badge?.textContent?.trim()).toContain('Sin conexión');

      const banner = el.querySelector('[data-testid="offline-banner"]');
      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain(
        'Sin conexión. Para registrar operaciones necesitas volver a estar en línea.',
      );
    });

    it('should render update banner when a new PWA version is available', () => {
      pwaUpdateService.setMockUpdateAvailable(false);
      fixture.detectChanges();
      let el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="update-banner"]')).toBeNull();

      pwaUpdateService.setMockUpdateAvailable(true);
      fixture.detectChanges();
      el = fixture.nativeElement as HTMLElement;
      const banner = el.querySelector('[data-testid="update-banner"]');
      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain('Nueva versión disponible.');
    });

    it('should invoke applyUpdate when update action button is clicked', () => {
      const applySpy = vi.spyOn(pwaUpdateService, 'applyUpdate').mockResolvedValue(true);
      pwaUpdateService.setMockUpdateAvailable(true);
      fixture.detectChanges();

      const btn = fixture.nativeElement.querySelector(
        '[data-testid="btn-update-pwa"]',
      ) as HTMLButtonElement;
      expect(btn).not.toBeNull();
      btn.click();

      expect(applySpy).toHaveBeenCalled();
    });

    it('should include Equipo navigation item when user holds manage_members capability', () => {
      mockPermissions.set([...defaultOwnerBusiness.permissions, 'manage_members']);
      fixture.detectChanges();

      expect(component.canManageMembers()).toBe(true);
      const navItems = component.desktopNavItems();
      expect(navItems.some((item) => item.path === '/team' && item.label === 'Equipo')).toBe(true);

      const el = fixture.nativeElement as HTMLElement;
      const teamDesktopLink = Array.from(el.querySelectorAll('.desktop-sidebar a.nav-link')).find(
        (a) => a.textContent?.includes('Equipo'),
      );
      expect(teamDesktopLink).toBeTruthy();
    });

    it('should include Sucursales and Cajas when user holds view_branch and view_register capabilities', () => {
      mockPermissions.set([...defaultOwnerBusiness.permissions, 'view_branch', 'view_register']);
      fixture.detectChanges();

      expect(component.canViewBranches()).toBe(true);
      expect(component.canViewRegisters()).toBe(true);

      const navItems = component.desktopNavItems();
      expect(
        navItems.some((item) => item.path === '/branches' && item.label === 'Sucursales'),
      ).toBe(true);
      expect(navItems.some((item) => item.path === '/registers' && item.label === 'Cajas')).toBe(
        true,
      );
    });

    it('should include Configuración when user holds manage_business capability', () => {
      mockPermissions.set([...defaultOwnerBusiness.permissions, 'manage_business']);
      fixture.detectChanges();

      expect(component.canManageBusiness()).toBe(true);
      const navItems = component.desktopNavItems();
      expect(
        navItems.some((item) => item.path === '/settings' && item.label === 'Configuración'),
      ).toBe(true);
    });

    it('should expose Identidad only with manage_business_settings capability', () => {
      mockPermissions.set(['manage_business_settings']);
      fixture.detectChanges();

      expect(component.canManageBusinessIdentity()).toBe(true);
      expect(component.canManageBusiness()).toBe(false);
      const navItems = component.desktopNavItems();
      expect(
        navItems.some((item) => item.path === '/settings/identity' && item.label === 'Identidad'),
      ).toBe(true);
      expect(
        navItems.some((item) => item.path === '/settings' && item.label === 'Configuración'),
      ).toBe(false);
    });

    it('should expose Mi plan to roles with view_subscription capability', () => {
      mockPermissions.set(['view_subscription']);
      fixture.detectChanges();

      expect(component.canViewSubscription()).toBe(true);
      const navItems = component.desktopNavItems();
      expect(
        navItems.some((item) => item.path === '/settings/plan' && item.label === 'Mi plan'),
      ).toBe(true);
    });

    describe('Workflow Mode Navigation Adaptation', () => {
      it('should expose Ventas, Pagos, and Caja in desktop nav in FULL mode', () => {
        mockWorkflowMode.set('FULL');
        mockIsFullMode.set(true);
        mockIsDigitalOnlyMode.set(false);
        fixture.detectChanges();

        const navItems = component.desktopNavItems();
        expect(navItems.some((i) => i.path === '/sales' && i.label === 'Ventas')).toBe(true);
        expect(navItems.some((i) => i.path === '/payments' && i.label === 'Pagos')).toBe(true);
        expect(navItems.some((i) => i.path === '/cash' && i.label === 'Caja')).toBe(true);
        expect(component.workflowBadgeText()).toBe('Ventas + cobros');

        const el = fixture.nativeElement as HTMLElement;
        const badgeEl = el.querySelector('[data-testid="badge-workflow-full"]');
        expect(badgeEl).toBeTruthy();
        expect(badgeEl?.textContent).toContain('Ventas + cobros');

        // Mobile bottom nav in FULL mode has Nueva venta CTA and Caja
        expect(el.querySelector('[data-testid="bottom-nav-nueva-venta"]')).toBeTruthy();
        expect(el.querySelector('[data-testid="bottom-nav-caja"]')).toBeTruthy();
        expect(el.querySelector('[data-testid="bottom-nav-escanear"]')).toBeNull();
      });

      it('should adapt navigation in DIGITAL_ONLY mode: remove Ventas, expose Escanear and Cobros digitales', () => {
        mockWorkflowMode.set('DIGITAL_ONLY');
        mockIsFullMode.set(false);
        mockIsDigitalOnlyMode.set(true);
        fixture.detectChanges();

        const navItems = component.desktopNavItems();
        // Ventas is removed from primary desktop nav
        expect(navItems.some((i) => i.path === '/sales')).toBe(false);
        expect(navItems.some((i) => i.path === '/sales/new')).toBe(false);
        // Escanear and Cobros digitales are primary
        expect(navItems.some((i) => i.path === '/payments/capture' && i.label === 'Escanear')).toBe(
          true,
        );
        expect(navItems.some((i) => i.path === '/payments' && i.label === 'Cobros digitales')).toBe(
          true,
        );
        expect(navItems.some((i) => i.path === '/cash')).toBe(false);
        expect(navItems.some((i) => i.path === '/registers')).toBe(false);

        expect(component.workflowBadgeText()).toBe('Solo cobros');

        const el = fixture.nativeElement as HTMLElement;
        const badgeEl = el.querySelector('[data-testid="badge-workflow-digital_only"]');
        expect(badgeEl).toBeTruthy();
        expect(badgeEl?.textContent).toContain('Solo cobros');

        // Mobile bottom nav in DIGITAL_ONLY mode has Escanear thumb CTA and Cobros
        expect(el.querySelector('[data-testid="bottom-nav-escanear"]')).toBeTruthy();
        expect(el.querySelector('[data-testid="bottom-nav-cobros"]')).toBeTruthy();
        expect(el.querySelector('[data-testid="bottom-nav-nueva-venta"]')).toBeNull();
      });

      it('INVARIANT: workflow_mode does not alter role or permissions in shell', () => {
        mockWorkflowMode.set('FULL');
        mockIsFullMode.set(true);
        mockIsDigitalOnlyMode.set(false);
        fixture.detectChanges();

        const fullRole = component.role();
        const fullReports = component.canViewReports();
        const fullCreateSale = component.canCreateSale();

        mockWorkflowMode.set('DIGITAL_ONLY');
        mockIsFullMode.set(false);
        mockIsDigitalOnlyMode.set(true);
        fixture.detectChanges();

        expect(component.role()).toBe(fullRole);
        expect(component.canViewReports()).toBe(fullReports);
        expect(component.canCreateSale()).toBe(fullCreateSale);
      });
    });
  });
});
