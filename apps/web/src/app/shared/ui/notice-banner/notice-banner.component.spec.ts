import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  InfoCircleOutline,
  ExclamationCircleOutline,
  CloseCircleOutline,
  CheckCircleOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';

import { NoticeBannerComponent } from './notice-banner.component';

describe('NoticeBannerComponent', () => {
  let fixture: ComponentFixture<NoticeBannerComponent>;
  let component: NoticeBannerComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoticeBannerComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          InfoCircleOutline,
          ExclamationCircleOutline,
          CloseCircleOutline,
          CheckCircleOutline,
          SyncOutline,
        ]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NoticeBannerComponent);
    component = fixture.componentInstance;
  });

  it('should render error variant with role="alert"', () => {
    fixture.componentRef.setInput('variant', 'error');
    fixture.componentRef.setInput('title', 'Error crítico');
    fixture.componentRef.setInput('message', 'No se pudo cargar la información');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.notice-banner');
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(el.textContent).toContain('Error crítico');
    expect(el.textContent).toContain('No se pudo cargar la información');
  });

  it('should render loading variant with role="status" and aria-live="polite"', () => {
    fixture.componentRef.setInput('variant', 'loading');
    fixture.componentRef.setInput('message', 'Cargando...');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.notice-banner');
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.getAttribute('aria-live')).toBe('polite');
  });

  it('should emit actionClick when action button is pressed', () => {
    fixture.componentRef.setInput('variant', 'error');
    fixture.componentRef.setInput('actionLabel', 'Reintentar');
    fixture.detectChanges();

    let clicked = false;
    component.actionClick.subscribe(() => {
      clicked = true;
    });

    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector('button.banner-action-btn') as HTMLButtonElement;
    expect(button).not.toBeNull();
    button.click();
    expect(clicked).toBe(true);
  });

  it('should render action link when actionRouterLink is passed', () => {
    fixture.componentRef.setInput('variant', 'info');
    fixture.componentRef.setInput('actionLabel', 'Abrir caja');
    fixture.componentRef.setInput('actionRouterLink', '/cash');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const link = el.querySelector('a.banner-action-link');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/cash');
  });
});
