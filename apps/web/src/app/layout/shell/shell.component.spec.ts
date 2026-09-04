import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  DashboardOutline,
  MenuOutline,
  CloseOutline,
  ShoppingCartOutline,
  CreditCardOutline,
  WalletOutline,
  BarChartOutline,
} from '@ant-design/icons-angular/icons';

import { ShellComponent } from './shell.component';

describe('ShellComponent', () => {
  let component: ShellComponent;
  let fixture: ComponentFixture<ShellComponent>;

  beforeEach(async () => {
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
        ]),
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
});
