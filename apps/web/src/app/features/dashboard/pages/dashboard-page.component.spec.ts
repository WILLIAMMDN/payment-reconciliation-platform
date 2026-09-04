import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckCircleOutline,
  InfoCircleOutline,
} from '@ant-design/icons-angular/icons';

import { DashboardPageComponent } from './dashboard-page.component';

describe('DashboardPageComponent', () => {
  let component: DashboardPageComponent;
  let fixture: ComponentFixture<DashboardPageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardPageComponent],
      providers: [provideNzIcons([CheckCircleOutline, InfoCircleOutline])],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the dashboard page component', () => {
    expect(component).toBeTruthy();
  });

  it('should display architecture verification checklist', () => {
    const el = fixture.nativeElement as HTMLElement;
    const checklistItems = el.querySelectorAll('.checklist-item');
    expect(checklistItems.length).toBe(4);
    expect(el.textContent).toContain('Angular 22 Core & Standalone APIs');
  });

  it('should explicitly display the financial invariant notice', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Cero datos financieros inventados');
  });
});
