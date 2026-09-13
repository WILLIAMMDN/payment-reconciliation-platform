import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { InboxOutline, ShoppingCartOutline } from '@ant-design/icons-angular/icons';

import { EmptyStateComponent } from './empty-state.component';

describe('EmptyStateComponent', () => {
  let fixture: ComponentFixture<EmptyStateComponent>;
  let component: EmptyStateComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EmptyStateComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([InboxOutline, ShoppingCartOutline]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EmptyStateComponent);
    component = fixture.componentInstance;
  });

  it('should create and render title and message', () => {
    fixture.componentRef.setInput('title', 'Sin ventas');
    fixture.componentRef.setInput('message', 'No hay registros disponibles');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Sin ventas');
    expect(el.textContent).toContain('No hay registros disponibles');
  });

  it('should render routerLink action when actionRouterLink is provided', () => {
    fixture.componentRef.setInput('title', 'Sin ventas');
    fixture.componentRef.setInput('actionLabel', 'Nueva venta');
    fixture.componentRef.setInput('actionRouterLink', '/sales/new');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const link = el.querySelector('a.empty-state-action-link');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe('/sales/new');
    expect(link?.textContent).toContain('Nueva venta');
  });

  it('should emit actionClick when action button is clicked', () => {
    fixture.componentRef.setInput('title', 'Sin turnos');
    fixture.componentRef.setInput('actionLabel', 'Reintentar');
    fixture.detectChanges();

    let clicked = false;
    component.actionClick.subscribe(() => {
      clicked = true;
    });

    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector('button.empty-state-action-btn') as HTMLButtonElement;
    expect(button).not.toBeNull();
    button.click();
    expect(clicked).toBe(true);
  });
});
