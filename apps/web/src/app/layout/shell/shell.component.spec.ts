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
} from '@ant-design/icons-angular/icons';

import { ShellComponent } from './shell.component';
import { BusinessContextService } from '../../core/business/business-context.service';
import { CurrentBusiness } from '../../core/business/current-business.model';

describe('ShellComponent', () => {
  let component: ShellComponent;
  let fixture: ComponentFixture<ShellComponent>;
  let mockBusinessService: { getCurrentBusiness: ReturnType<typeof vi.fn> };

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
        ]),
        { provide: BusinessContextService, useValue: mockBusinessService },
      ],
    }).compileComponents();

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
});
