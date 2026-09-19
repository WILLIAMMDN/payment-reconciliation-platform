import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzDrawerComponent, NzDrawerContentDirective } from 'ng-zorro-antd/drawer';

import { BusinessContextService } from '../../core/business/business-context.service';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { PwaUpdateService } from '../../core/pwa/pwa-update.service';
import { AuthSessionService } from '../../core/auth/auth-session.service';
import { BusinessOnboardingComponent } from '../../features/business-onboarding/business-onboarding.component';
import { BusinessSelectorComponent } from '../../features/business-selector/business-selector.component';

export interface NavItem {
  readonly label: string;
  readonly path: string;
  readonly icon: string;
}

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    NzIconDirective,
    NzDrawerComponent,
    NzDrawerContentDirective,
    BusinessOnboardingComponent,
    BusinessSelectorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  private readonly businessService = inject(BusinessContextService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly pwaUpdate = inject(PwaUpdateService);
  private readonly authSession = inject(AuthSessionService);
  private readonly router = inject(Router);

  // AUTH-002: only meaningful outside development (no Supabase session exists in dev).
  readonly isAuthenticated = this.authSession.isAuthenticated;

  readonly isOnline = this.connectivity.isOnline;
  readonly updateAvailable = this.pwaUpdate.updateAvailable;
  readonly canSafelyReload = this.pwaUpdate.canSafelyReload;

  // Bootstrap and Business state
  readonly bootstrapStatus = this.businessService.bootstrapStatus;
  readonly activeBusiness = this.businessService.activeBusiness;
  readonly activeBusinessId = this.businessService.activeBusinessId;
  readonly businessDisplayName = this.businessService.businessDisplayName;
  readonly role = this.businessService.role;
  readonly operatingMode = this.businessService.operatingMode;
  readonly workflowMode = this.businessService.workflowMode;
  readonly isFullMode = this.businessService.isFullMode;
  readonly isDigitalOnlyMode = this.businessService.isDigitalOnlyMode;
  readonly isSoloMode = this.businessService.isSoloMode;
  readonly isTeamMode = this.businessService.isTeamMode;
  readonly errorMessage = this.businessService.errorMessage;
  readonly availableBusinesses = this.businessService.availableBusinesses;

  readonly isMobileDrawerOpen = signal<boolean>(false);

  // Canonical capability queries
  readonly canViewReports = computed(() =>
    this.businessService.hasPermission('view_financial_audit')
  );

  readonly canCreateSale = computed(() =>
    this.businessService.hasPermission('create_sale')
  );

  readonly canViewSales = computed(() =>
    this.businessService.hasPermission('view_sale')
  );

  readonly canViewPayments = computed(() =>
    this.businessService.hasPermission('view_payment') ||
    this.businessService.hasPermission('review_payment_evidence') ||
    this.businessService.hasPermission('create_digital_payment')
  );

  readonly canCaptureDigital = computed(() =>
    this.businessService.hasPermission('create_digital_payment') &&
    this.businessService.hasPermission('create_payment_evidence')
  );

  readonly canOperateCash = computed(() =>
    this.businessService.hasPermission('open_shift') ||
    this.businessService.hasPermission('view_shift')
  );

  readonly canCloseShift = computed(() =>
    this.businessService.hasPermission('close_shift')
  );

  readonly canManageMembers = computed(() =>
    this.businessService.hasPermission('manage_members')
  );

  readonly canViewBranches = computed(() =>
    this.businessService.hasPermission('view_branch')
  );

  readonly canViewRegisters = computed(() =>
    this.businessService.hasPermission('view_register')
  );

  readonly canManageBusiness = computed(() =>
    this.businessService.hasPermission('manage_business')
  );

  readonly canManageBusinessIdentity = computed(() =>
    this.businessService.hasPermission('manage_business_settings')
  );

  readonly canViewSubscription = computed(() =>
    this.businessService.hasPermission('view_subscription')
  );

  readonly roleBadgeText = computed(() => {
    switch (this.role()) {
      case 'OWNER':
        return 'Dueño';
      case 'ADMIN':
        return 'Admin';
      case 'WORKER':
        return 'Cajero';
      default:
        return '';
    }
  });

  readonly modeBadgeText = computed(() => {
    switch (this.operatingMode()) {
      case 'SOLO':
        return 'Solo';
      case 'TEAM':
        return 'Equipo';
      default:
        return '';
    }
  });

  readonly workflowBadgeText = computed(() => {
    switch (this.workflowMode()) {
      case 'FULL':
        return 'Ventas + cobros';
      case 'DIGITAL_ONLY':
        return 'Solo cobros';
      default:
        return '';
    }
  });

  readonly desktopNavItems = computed<readonly NavItem[]>(() => {
    const items: NavItem[] = [
      { label: 'Inicio', path: '/dashboard', icon: 'dashboard' },
    ];

    if (this.isFullMode()) {
      if (this.canCreateSale()) items.push({ label: 'Nueva venta', path: '/sales/new', icon: 'plus' });
      if (this.canViewSales()) items.push({ label: 'Ventas', path: '/sales', icon: 'shopping-cart' });
      if (this.canViewPayments()) items.push({ label: 'Pagos', path: '/payments', icon: 'credit-card' });
      if (this.canOperateCash()) items.push({ label: 'Caja', path: '/cash', icon: 'wallet' });
    } else {
      if (this.canCaptureDigital()) items.push({ label: 'Escanear', path: '/payments/capture', icon: 'scan' });
      if (this.canViewPayments()) items.push({ label: 'Cobros digitales', path: '/payments', icon: 'credit-card' });
    }

    if (this.canViewPayments()) {
      items.push({ label: 'Ventas POS', path: '/integrations', icon: 'appstore' });
    }

    if (this.canViewReports()) {
      items.push({ label: 'Reportes', path: '/reports', icon: 'bar-chart' });
    }

    if (this.canManageMembers()) {
      items.push({ label: 'Equipo', path: '/team', icon: 'team' });
    }

    if (this.canViewBranches()) {
      items.push({ label: 'Sucursales', path: '/branches', icon: 'shop' });
    }

    if (this.isFullMode() && this.canViewRegisters()) {
      items.push({ label: 'Cajas', path: '/registers', icon: 'appstore' });
    }

    if (this.canManageBusiness()) {
      items.push({ label: 'Configuración', path: '/settings', icon: 'setting' });
    }

    if (this.canManageBusinessIdentity()) {
      items.push({ label: 'Identidad', path: '/settings/identity', icon: 'setting' });
    }

    if (this.canViewSubscription()) {
      items.push({ label: 'Mi plan', path: '/settings/plan', icon: 'appstore' });
    }

    return items;
  });

  constructor() {
    this.loadBusinessContext();
  }

  loadBusinessContext(): void {
    this.businessService.bootstrap().subscribe();
  }

  retryBootstrap(): void {
    this.loadBusinessContext();
  }

  openBusinessSelector(): void {
    this.closeMobileDrawer();
    this.businessService.openBusinessSelector();
  }

  startNewBusinessOnboarding(): void {
    this.closeMobileDrawer();
    this.businessService.startOnboarding();
  }

  toggleMobileDrawer(): void {
    this.isMobileDrawerOpen.update((open) => !open);
  }

  closeMobileDrawer(): void {
    this.isMobileDrawerOpen.set(false);
  }

  navigateTo(path: string): void {
    this.closeMobileDrawer();
    this.router.navigate([path]);
  }

  @HostListener('window:keydown.escape')
  onEscape(): void {
    if (this.isMobileDrawerOpen()) {
      this.closeMobileDrawer();
    }
  }

  async onApplyUpdate(): Promise<void> {
    await this.pwaUpdate.applyUpdate();
  }

  signOut(): void {
    this.closeMobileDrawer();
    this.authSession.signOut().subscribe(() => {
      this.router.navigate(['/login']);
    });
  }
}
