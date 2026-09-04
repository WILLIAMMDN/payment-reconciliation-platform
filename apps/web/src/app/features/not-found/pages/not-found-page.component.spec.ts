import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { NotFoundPageComponent } from './not-found-page.component';

describe('NotFoundPageComponent', () => {
  let component: NotFoundPageComponent;
  let fixture: ComponentFixture<NotFoundPageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NotFoundPageComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(NotFoundPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the not found component', () => {
    expect(component).toBeTruthy();
  });

  it('should display 404 title and return button', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('404');
    const returnLink = el.querySelector('a.return-btn');
    expect(returnLink).not.toBeNull();
    expect(returnLink?.getAttribute('href')).toBe('/dashboard');
  });
});
