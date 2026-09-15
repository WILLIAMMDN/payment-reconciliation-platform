import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckOutline,
  ExclamationCircleOutline,
  SyncOutline,
  WifiOutline,
  ShopOutline,
  ArrowRightOutline,
  LeftOutline,
  SafetyOutline,
  InfoCircleOutline,
  BranchesOutline,
  CheckCircleOutline,
} from '@ant-design/icons-angular/icons';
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
    enterActiveBusiness: ReturnType<typeof vi.fn>;
  };
  let connectivityService: ConnectivityService;

  beforeEach(async () => {
    mockBusinessContext = {
      availableBusinesses: signal([]),
      createBusiness: vi.fn(),
      openBusinessSelector: vi.fn(),
      enterActiveBusiness: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BusinessOnboardingComponent],
      providers: [
        provideAnimationsAsync(),
        provideNzIcons([
          CheckOutline,
          ExclamationCircleOutline,
          SyncOutline,
          WifiOutline,
          ShopOutline,
          ArrowRightOutline,
          LeftOutline,
          SafetyOutline,
          InfoCircleOutline,
          BranchesOutline,
          CheckCircleOutline,
        ]),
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

  it('should create the onboarding component and start on step 1 (Overview)', () => {
    expect(component).toBeTruthy();
    expect(component.currentStep()).toBe(1);
    const step1El = fixture.nativeElement.querySelector('[data-testid="onboarding-step-1"]');
    expect(step1El).toBeTruthy();
    const indicator = fixture.nativeElement.querySelector('[data-testid="step-indicator"]');
    expect(indicator.textContent.trim()).toBe('1 de 4');
  });

  it('should advance from Step 1 to Step 2 when clicking "Empezar configuración"', () => {
    const startBtn = fixture.nativeElement.querySelector('[data-testid="btn-start-config"]') as HTMLButtonElement;
    startBtn.click();
    fixture.detectChanges();

    expect(component.currentStep()).toBe(2);
    const step2El = fixture.nativeElement.querySelector('[data-testid="onboarding-step-2"]');
    expect(step2El).toBeTruthy();
  });

  it('Step 2: should default to SOLO operating mode ("Trabajo solo") and allow toggling to TEAM', () => {
    component.currentStep.set(2);
    fixture.detectChanges();

    expect(component.operatingMode()).toBe('SOLO');
    const soloOption = fixture.nativeElement.querySelector('[data-testid="mode-option-solo"]');
    expect(soloOption.classList.contains('selected')).toBe(true);

    const teamOption = fixture.nativeElement.querySelector('[data-testid="mode-option-team"]') as HTMLElement;
    teamOption.click();
    fixture.detectChanges();

    expect(component.operatingMode()).toBe('TEAM');
    expect(teamOption.classList.contains('selected')).toBe(true);

    // Keyboard selection test
    component.onModeKeydown(new KeyboardEvent('keydown', { key: ' ' }), 'SOLO');
    expect(component.operatingMode()).toBe('SOLO');
  });

  it('Step 2: should allow navigating back to Step 1 via back button', () => {
    component.currentStep.set(2);
    fixture.detectChanges();

    const backBtn = fixture.nativeElement.querySelector('[data-testid="btn-back-step-2"]') as HTMLButtonElement;
    backBtn.click();
    fixture.detectChanges();

    expect(component.currentStep()).toBe(1);
  });

  it('Step 2 to Step 3: should advance to Step 3 when clicking "Continuar"', () => {
    component.currentStep.set(2);
    fixture.detectChanges();

    const continueBtn = fixture.nativeElement.querySelector('[data-testid="btn-continue-step-2"]') as HTMLButtonElement;
    continueBtn.click();
    fixture.detectChanges();

    expect(component.currentStep()).toBe(3);
    const step3El = fixture.nativeElement.querySelector('[data-testid="onboarding-step-3"]');
    expect(step3El).toBeTruthy();
  });

  it('Step 3: should default to FULL workflow mode ("Ventas + cobros") and allow toggling to DIGITAL_ONLY', () => {
    component.currentStep.set(3);
    fixture.detectChanges();

    expect(component.workflowMode()).toBe('FULL');
    const fullOption = fixture.nativeElement.querySelector('[data-testid="workflow-option-full"]');
    expect(fullOption.classList.contains('selected')).toBe(true);

    const digitalOption = fixture.nativeElement.querySelector('[data-testid="workflow-option-digital-only"]') as HTMLElement;
    digitalOption.click();
    fixture.detectChanges();

    expect(component.workflowMode()).toBe('DIGITAL_ONLY');
    expect(digitalOption.classList.contains('selected')).toBe(true);

    // Keyboard navigation
    component.onWorkflowKeydown(new KeyboardEvent('keydown', { key: 'Enter' }), 'FULL');
    expect(component.workflowMode()).toBe('FULL');
  });

  it('Step 3 to Step 4: should advance to Step 4 when clicking "Continuar"', () => {
    component.currentStep.set(3);
    fixture.detectChanges();

    const continueBtn = fixture.nativeElement.querySelector('[data-testid="btn-continue-step-3"]') as HTMLButtonElement;
    continueBtn.click();
    fixture.detectChanges();

    expect(component.currentStep()).toBe(4);
    const step4El = fixture.nativeElement.querySelector('[data-testid="onboarding-step-4"]');
    expect(step4El).toBeTruthy();
  });

  it('Step 4: should disable submit button when name is blank', () => {
    component.currentStep.set(4);
    component.businessName.set('   ');
    fixture.detectChanges();

    expect(component.isValid()).toBe(false);
    const submitBtn = fixture.nativeElement.querySelector('[data-testid="btn-create-business"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('Step 4 to Step 5: should submit business with operating_mode and workflow_mode and display Step 5 (Listo)', () => {
    component.currentStep.set(4);
    component.businessName.set('Arca del Ángel');
    component.operatingMode.set('TEAM');
    component.workflowMode.set('DIGITAL_ONLY');
    fixture.detectChanges();

    mockBusinessContext.createBusiness.mockReturnValue(of({
      id: 'new-biz-arca',
      name: 'Arca del Ángel',
      currency: 'PEN',
      timezone: 'America/Lima',
      operating_mode: 'TEAM',
      workflow_mode: 'DIGITAL_ONLY',
      role: 'OWNER',
      created_at: '2026-09-15T00:00:00Z',
      updated_at: '2026-09-15T00:00:00Z',
    }));

    component.submitOnboarding();

    expect(mockBusinessContext.createBusiness).toHaveBeenCalledWith(
      {
        name: 'Arca del Ángel',
        operating_mode: 'TEAM',
        workflow_mode: 'DIGITAL_ONLY',
        currency: 'PEN',
        timezone: 'America/Lima',
      },
      expect.any(String),
      false
    );

    fixture.detectChanges();
    expect(component.currentStep()).toBe(5);

    const summaryEl = fixture.nativeElement.querySelector('[data-testid="onboarding-summary-card"]');
    expect(summaryEl.textContent).toContain('Tengo equipo');
    expect(summaryEl.textContent).toContain('Solo cobros digitales');
    expect(summaryEl.textContent).toContain('Arca del Ángel');
  });

  it('Step 5: clicking "Entrar a Qadra" should call enterActiveBusiness()', () => {
    component.currentStep.set(5);
    component.businessName.set('Mi Negocio');
    fixture.detectChanges();

    const enterBtn = fixture.nativeElement.querySelector('[data-testid="btn-enter-business"]') as HTMLButtonElement;
    enterBtn.click();

    expect(mockBusinessContext.enterActiveBusiness).toHaveBeenCalled();
  });

  it('should reuse the exact same Idempotency-Key on retry with unchanged inputs', () => {
    component.currentStep.set(4);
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
    component.currentStep.set(4);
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
    component.currentStep.set(4);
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
    component.currentStep.set(4);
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
