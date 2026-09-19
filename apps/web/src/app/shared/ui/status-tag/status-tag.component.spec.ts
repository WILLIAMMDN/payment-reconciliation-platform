import { ComponentFixture, TestBed } from '@angular/core/testing';

import { StatusTagComponent } from './status-tag.component';

describe('StatusTagComponent', () => {
  let fixture: ComponentFixture<StatusTagComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StatusTagComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StatusTagComponent);
  });

  it('renders the supplied label and semantic tone without decorative dots', () => {
    fixture.componentRef.setInput('label', 'Turno Activo');
    fixture.componentRef.setInput('tone', 'success');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Turno Activo');
    expect(element.querySelector('.status-tag')).not.toBeNull();
    expect(element.querySelector('.status-dot')).toBeNull();
    expect(element.classList.contains('tone-success')).toBe(true);
  });
});
