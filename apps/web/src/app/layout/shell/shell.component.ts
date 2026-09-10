import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzDrawerComponent, NzDrawerContentDirective } from 'ng-zorro-antd/drawer';
import { NzTagComponent } from 'ng-zorro-antd/tag';

import { BusinessContextService } from '../../core/business/business-context.service';
import { CurrentBusiness } from '../../core/business/current-business.model';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { PwaUpdateService } from '../../core/pwa/pwa-update.service';

export interface NavItem {
  readonly label: string;
  readonly path: string;
  readonly icon: string;
}

export interface BusinessState {
  readonly status: 'loading' | 'success' | 'error';
  readonly business: CurrentBusiness | null;
  readonly error: string | null;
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
    NzTagComponent,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  private readonly businessService = inject(BusinessContextService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly pwaUpdate = inject(PwaUpdateService);

  readonly isOnline = this.connectivity.isOnline;
  readonly updateAvailable = this.pwaUpdate.updateAvailable;
  readonly canSafelyReload = this.pwaUpdate.canSafelyReload;

  readonly isMobileMenuOpen = signal<boolean>(false);

  readonly businessState = signal<BusinessState>({
    status: 'loading',
    business: null,
    error: null,
  });

  readonly businessDisplayName = computed(() => {
    const state = this.businessState();
    if (state.status === 'loading') {
      return 'Cargando negocio…';
    }
    if (state.status === 'success' && state.business) {
      return state.business.name;
    }
    return 'Mi Negocio';
  });

  readonly navItems: readonly NavItem[] = [
    { label: 'Dashboard', path: '/dashboard', icon: 'dashboard' },
    { label: 'Ventas', path: '/sales', icon: 'shopping-cart' },
    { label: 'Pagos', path: '/payments', icon: 'credit-card' },
    { label: 'Caja', path: '/cash', icon: 'wallet' },
    { label: 'Reportes', path: '/reports', icon: 'bar-chart' },
  ];

  constructor() {
    this.loadBusinessContext();
  }

  loadBusinessContext(): void {
    this.businessState.set({ status: 'loading', business: null, error: null });
    this.businessService.getCurrentBusiness().subscribe({
      next: (business) => {
        this.businessState.set({ status: 'success', business, error: null });
      },
      error: (err: unknown) => {
        const message = err instanceof Error ? err.message : 'Error al cargar negocio';
        this.businessState.set({
          status: 'error',
          business: null,
          error: message,
        });
      },
    });
  }

  toggleMobileMenu(): void {
    this.isMobileMenuOpen.update((open) => !open);
  }

  closeMobileMenu(): void {
    this.isMobileMenuOpen.set(false);
  }

  @HostListener('window:keydown.escape')
  onEscape(): void {
    if (this.isMobileMenuOpen()) {
      this.closeMobileMenu();
    }
  }

  async onApplyUpdate(): Promise<void> {
    await this.pwaUpdate.applyUpdate();
  }
}
