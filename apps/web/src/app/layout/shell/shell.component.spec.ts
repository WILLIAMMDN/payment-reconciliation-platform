import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { of, throwError, Subject } from 'rxjs';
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
  CloudSyncOutline,
  ReloadOutline,
} from '@ant-design/icons-angular/icons';

import { ShellComponent } from './shell.component';
import { BusinessContextService } from '../../core/business/business-context.service';
import { CurrentBusiness } from '../../core/business/current-business.model';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { PwaUpdateService } from '../../core/pwa/pwa-update.service';

describe('ShellComponent', () => {
  let component: ShellComponent;
  let fixture: ComponentFixture<ShellComponent>;
  let mockBusinessService: { getCurrentBusiness: ReturnType<typeof vi.fn> };
  let connectivityService: ConnectivityService;
  let pwaUpdateService: PwaUpdateService;

  const defaultBusiness: CurrentBusiness = {
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Bodega San José',
    currency: 'PEN',
    timezone: 'America/Lima',
    createdAt: '2026-09-04T01:04:07Z',
    updatedAt: '2026-09-04T01:04:07Z',
  };

  beforeEach(async () => {
    mockBusinessService = {
      getCurrentBusiness: vi.fn().mockReturnValue(of(defaultBusiness)),
    };

    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideRouter([]),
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
          CloudSyncOutline,
          ReloadOutline,
        ]),
        { provide: BusinessContextService, useValue: mockBusinessService },
      ],
    }).compileComponents();

    connectivityService = TestBed.inject(ConnectivityService);
    pwaUpdateService = TestBed.inject(PwaUpdateService);

    fixture = TestBed.createComponent(ShellComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the shell component', () => {
    expect(component).toBeTruthy();
  });

  it('should render semantic landmarks: header, aside, and main', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('header.app-header')).not.toBeNull();
    expect(el.querySelector('aside.desktop-sidebar')).not.toBeNull();
    expect(el.querySelector('main#main-content')).not.toBeNull();
  });

  it('should render skip-to-content accessibility link', () => {
    const el = fixture.nativeElement as HTMLElement;
    const skipLink = el.querySelector('a.skip-link');
    expect(skipLink).not.toBeNull();
    expect(skipLink?.getAttribute('href')).toBe('#main-content');
  });

  it('should toggle mobile menu and update aria-expanded', () => {
    expect(component.isMobileMenuOpen()).toBe(false);

    component.toggleMobileMenu();
    fixture.detectChanges();
    expect(component.isMobileMenuOpen()).toBe(true);

    const toggleBtn = fixture.nativeElement.querySelector('.mobile-toggle-btn') as HTMLElement;
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    component.closeMobileMenu();
    fixture.detectChanges();
    expect(component.isMobileMenuOpen()).toBe(false);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
  });

  it('should close mobile menu on escape key press', () => {
    component.toggleMobileMenu();
    expect(component.isMobileMenuOpen()).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.isMobileMenuOpen()).toBe(false);
  });

  describe('Business Context Display', () => {
    it('should display "Cargando negocio…" while loading', () => {
      const pendingSubject = new Subject<CurrentBusiness>();
      mockBusinessService.getCurrentBusiness.mockReturnValue(pendingSubject.asObservable());

      component.loadBusinessContext();
      fixture.detectChanges();

      expect(component.businessDisplayName()).toBe('Cargando negocio…');
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="business-name"]')?.textContent?.trim()).toBe('Cargando negocio…');
    });

    it('should render the real business name on successful load', () => {
      expect(component.businessDisplayName()).toBe('Bodega San José');
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="business-name"]')?.textContent?.trim()).toBe('Bodega San José');
      expect(el.querySelector('[data-testid="sidebar-business-name"]')?.textContent?.trim()).toBe('Bodega San José');
    });

    it('should render neutral fallback "Mi Negocio" when business service fails', () => {
      mockBusinessService.getCurrentBusiness.mockReturnValue(throwError(() => new Error('Forbidden')));

      component.loadBusinessContext();
      fixture.detectChanges();

      expect(component.businessDisplayName()).toBe('Mi Negocio');
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-testid="business-name"]')?.textContent?.trim()).toBe('Mi Negocio');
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
      expect(banner?.textContent).toContain('Sin conexión. Para registrar ventas o pagos necesitas volver a estar en línea.');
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

      const btn = fixture.nativeElement.querySelector('[data-testid="btn-update-pwa"]') as HTMLButtonElement;
      expect(btn).not.toBeNull();
      btn.click();

      expect(applySpy).toHaveBeenCalled();
    });
  });
});
