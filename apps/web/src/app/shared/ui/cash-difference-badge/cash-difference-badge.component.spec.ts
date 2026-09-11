import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckCircleOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
} from '@ant-design/icons-angular/icons';
import { CashDifferenceBadgeComponent } from './cash-difference-badge.component';

describe('CashDifferenceBadgeComponent', () => {
  let component: CashDifferenceBadgeComponent;
  let fixture: ComponentFixture<CashDifferenceBadgeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CashDifferenceBadgeComponent],
      providers: [
        provideNzIcons([CheckCircleOutline, CloseCircleOutline, ExclamationCircleOutline]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CashDifferenceBadgeComponent);
    component = fixture.componentInstance;
  });

  it('renders BALANCED status with check icon and green text', () => {
    fixture.componentRef.setInput('status', 'BALANCED');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('.diff-badge');
    expect(badge).not.toBeNull();
    expect(badge?.classList.contains('diff-balanced')).toBe(true);
    expect(badge?.textContent).toContain('Cuadra');
    expect(component.iconName()).toBe('check-circle');
    expect(badge?.classList.contains('pill')).toBe(false);
  });

  it('renders SHORTAGE status with danger border-left rail and formatted amount', () => {
    fixture.componentRef.setInput('status', 'SHORTAGE');
    fixture.componentRef.setInput('differenceAmount', '-15.50');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('.diff-badge');
    expect(badge).not.toBeNull();
    expect(badge?.classList.contains('diff-deficit')).toBe(true);
    expect(badge?.textContent).toContain('Faltante');
    expect(component.iconName()).toBe('close-circle');
  });

  it('renders SURPLUS status with warning border-left rail and formatted amount', () => {
    fixture.componentRef.setInput('status', 'SURPLUS');
    fixture.componentRef.setInput('differenceAmount', '10.00');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('.diff-badge');
    expect(badge).not.toBeNull();
    expect(badge?.classList.contains('diff-surplus')).toBe(true);
    expect(badge?.textContent).toContain('Sobrante');
    expect(component.iconName()).toBe('exclamation-circle');
  });
});
