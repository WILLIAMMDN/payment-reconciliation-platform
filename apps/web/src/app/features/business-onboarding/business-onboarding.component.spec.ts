import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { CheckOutline, ExclamationCircleOutline, SyncOutline, WifiOutline, ShopOutline } from '@ant-design/icons-angular/icons';
import { of, throwError, Subject } from 'rxjs';
import { signal } from '@angular/core';

import { BusinessOnboardingComponent } from './business-onboarding.component';
import { BusinessContextService } from '../../core/business/business-context.service';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';

describe('BusinessOnboardingComponent', () => {
  let component: BusinessOnboardingComponent;
  let fixture: ComponentFixture<BusinessOnboardingComponent>;
  let mockBusinessContext: {
    availableBusinesses: ReturnType<typeof signal>;
    createBusiness: ReturnType<typeof vi.fn>;
    openBusinessSelector: ReturnType<typeof vi.fn>;
  };
  let connectivityService: ConnectivityService;

  beforeEach(async () => {
    mockBusinessContext = {
      availableBusinesses: signal([]),
      createBusiness: vi.fn(),
      openBusinessSelector: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BusinessOnboardingComponent],
      providers: [
        provideAnimationsAsync(),
        provideNzIcons([CheckOutline, ExclamationCircleOutline, SyncOutline, WifiOutline, ShopOutline]),
        { provide: BusinessContextService, useValue: mockBusinessContext },
        ConnectivityService,
      ],
    }).compileComponents();

    connectivityService = TestBed.inject(ConnectivityService);
    connectivityService.setMockOnline(true);

    fixture = TestBed.createComponent(BusinessOnboardingComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the onboarding component', () => {
    expect(component).toBeTruthy();
  });

  it('should default to SOLO operating mode ("Trabajo solo")', () => {
    expect(component.operatingMode()).toBe('SOLO');
    const soloOption = fixture.nativeElement.querySelector('[data-testid="mode-option-solo"]');
    expect(soloOption.classList.contains('selected')).toBe(true);
  });

  it('should allow toggling between SOLO and TEAM mode via click', () => {
    const teamOption = fixture.nativeElement.querySelector('[data-testid="mode-option-team"]') as HTMLElement;
    teamOption.click();
    fixture.detectChanges();

    expect(component.operatingMode()).toBe('TEAM');
    expect(teamOption.classList.contains('selected')).toBe(true);

    const soloOption = fixture.nativeElement.querySelector('[data-testid="mode-option-solo"]') as HTMLElement;
    soloOption.click();
    fixture.detectChanges();

    expect(component.operatingMode()).toBe('SOLO');
  });

  it('should allow mode selection with keyboard navigation (Enter/Space)', () => {
    component.onModeKeydown(new KeyboardEvent('keydown', { key: 'Enter' }), 'TEAM');
    expect(component.operatingMode()).toBe('TEAM');

    component.onModeKeydown(new KeyboardEvent('keydown', { key: ' ' }), 'SOLO');
    expect(component.operatingMode()).toBe('SOLO');
  });

  it('should disable submit button when name is blank or only whitespace', () => {
    component.businessName.set('   ');
    fixture.detectChanges();

    expect(component.isValid()).toBe(false);
    const submitBtn = fixture.nativeElement.querySelector('[data-testid="btn-create-business"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('should submit business creation with Peru defaults and stable Idempotency-Key', () => {
    mockBusinessContext.createBusiness.mockReturnValue(of({
      id: 'new-biz',
      name: 'Bodega El Roble',
      currency: 'PEN',
      timezone: 'America/Lima',
      operating_mode: 'SOLO',
      role: 'OWNER',
      created_at: '2026-09-04T00:00:00Z',
      updated_at: '2026-09-04T00:00:00Z',
    }));

    component.businessName.set('Bodega El Roble');
    fixture.detectChanges();

    component.submitOnboarding();

    expect(mockBusinessContext.createBusiness).toHaveBeenCalledWith(
      {
        name: 'Bodega El Roble',
        operating_mode: 'SOLO',
        currency: 'PEN',
        timezone: 'America/Lima',
      },
      expect.any(String)
    );
  });

  it('should reuse the exact same Idempotency-Key on retry with unchanged inputs', () => {
    mockBusinessContext.createBusiness.mockReturnValue(throwError(() => new Error('Network error')));

    component.businessName.set('Bodega Retry');
    fixture.detectChanges();

    // First attempt fails
    component.submitOnboarding();
    const firstKey = mockBusinessContext.createBusiness.mock.calls[0][1];

    // Retry with same payload
    component.submitOnboarding();
    const secondKey = mockBusinessContext.createBusiness.mock.calls[1][1];

    expect(secondKey).toBe(firstKey);
  });

  it('should generate a fresh Idempotency-Key if user modifies the form after an error', () => {
    mockBusinessContext.createBusiness.mockReturnValue(throwError(() => new Error('Conflict')));

    component.businessName.set('Nombre Inicial');
    fixture.detectChanges();

    component.submitOnboarding();
    const firstKey = mockBusinessContext.createBusiness.mock.calls[0][1];

    // Modify name
    component.businessName.set('Nombre Modificado');
    fixture.detectChanges();

    component.submitOnboarding();
    const secondKey = mockBusinessContext.createBusiness.mock.calls[1][1];

    expect(secondKey).not.toBe(firstKey);
  });

  it('should prevent double submission when double-tapped during active submission', () => {
    const pendingSubject = new Subject();
    mockBusinessContext.createBusiness.mockReturnValue(pendingSubject.asObservable());

    component.businessName.set('Double Tap Bodega');
    fixture.detectChanges();

    // First tap
    component.submitOnboarding();
    expect(component.isSubmitting()).toBe(true);

    // Second tap while submitting
    component.submitOnboarding();

    expect(mockBusinessContext.createBusiness).toHaveBeenCalledTimes(1);
  });

  it('should block submission when offline and display warning', () => {
    connectivityService.setMockOnline(false);
    component.businessName.set('Offline Bodega');
    fixture.detectChanges();

    component.submitOnboarding();

    expect(mockBusinessContext.createBusiness).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain('Sin conexión');
  });

  it('should allow returning to selector when available businesses exist', () => {
    mockBusinessContext.availableBusinesses.set([
      {
        id: 'existing-1',
        name: 'Existing',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'SOLO',
        role: 'OWNER',
      },
    ]);
    fixture.detectChanges();

    component.cancelToSelection();
    expect(mockBusinessContext.openBusinessSelector).toHaveBeenCalled();
  });
});
