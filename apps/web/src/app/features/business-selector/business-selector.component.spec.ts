import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckOutline,
  ExclamationCircleOutline,
  PlusOutline,
  SyncOutline,
  WifiOutline,
} from '@ant-design/icons-angular/icons';
import { of } from 'rxjs';
import { signal } from '@angular/core';
import { Router } from '@angular/router';

import { BusinessSelectorComponent } from './business-selector.component';
import { BusinessContextService } from '../../core/business/business-context.service';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { UserBusiness } from '../../core/business/current-business.model';

describe('BusinessSelectorComponent', () => {
  let component: BusinessSelectorComponent;
  let fixture: ComponentFixture<BusinessSelectorComponent>;
  let mockBusinessContext: {
    availableBusinesses: ReturnType<typeof signal<readonly UserBusiness[]>>;
    activeBusinessId: ReturnType<typeof signal<string | null>>;
    errorMessage: ReturnType<typeof signal<string | null>>;
    selectBusiness: ReturnType<typeof vi.fn>;
    startOnboarding: ReturnType<typeof vi.fn>;
    bootstrap: ReturnType<typeof vi.fn>;
  };
  let connectivityService: ConnectivityService;
  let mockRouter: { navigate: ReturnType<typeof vi.fn> };

  const mockBusinesses: readonly UserBusiness[] = [
    {
      id: 'biz-1',
      name: 'Bodega San José',
      currency: 'PEN',
      timezone: 'America/Lima',
      operating_mode: 'SOLO',
      role: 'OWNER',
    },
    {
      id: 'biz-2',
      name: 'Farmacia San Antonio',
      currency: 'PEN',
      timezone: 'America/Lima',
      operating_mode: 'TEAM',
      role: 'WORKER',
    },
  ];

  beforeEach(async () => {
    mockBusinessContext = {
      availableBusinesses: signal(mockBusinesses),
      activeBusinessId: signal('biz-1'),
      errorMessage: signal(null),
      selectBusiness: vi.fn().mockReturnValue(of({})),
      startOnboarding: vi.fn(),
      bootstrap: vi.fn().mockReturnValue(of(null)),
    };
    mockRouter = { navigate: vi.fn().mockResolvedValue(true) };

    await TestBed.configureTestingModule({
      imports: [BusinessSelectorComponent],
      providers: [
        provideAnimationsAsync(),
        provideNzIcons([
          CheckOutline,
          ExclamationCircleOutline,
          PlusOutline,
          SyncOutline,
          WifiOutline,
        ]),
        { provide: BusinessContextService, useValue: mockBusinessContext },
        { provide: Router, useValue: mockRouter },
        ConnectivityService,
      ],
    }).compileComponents();

    connectivityService = TestBed.inject(ConnectivityService);
    connectivityService.setMockOnline(true);

    fixture = TestBed.createComponent(BusinessSelectorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the selector component', () => {
    expect(component).toBeTruthy();
  });

  it('should render all available businesses with their roles and operating modes', () => {
    const items = fixture.nativeElement.querySelectorAll('[data-testid="business-selector-item"]');
    expect(items.length).toBe(2);

    expect(items[0].textContent).toContain('Bodega San José');
    expect(items[0].textContent).toContain('Dueño');
    expect(items[0].textContent).toContain('Trabajo solo');

    expect(items[1].textContent).toContain('Farmacia San Antonio');
    expect(items[1].textContent).toContain('Cajero');
    expect(items[1].textContent).toContain('Tengo equipo');
  });

  it('should highlight currently active business with Activo indicator', () => {
    const items = fixture.nativeElement.querySelectorAll('[data-testid="business-selector-item"]');
    expect(items[0].classList.contains('active-item')).toBe(true);
    expect(items[0].textContent).toContain('Activo');

    expect(items[1].classList.contains('active-item')).toBe(false);
    expect(items[1].textContent).toContain('Entrar');
  });

  it('should switch active business when "Entrar" is clicked', () => {
    const selectButtons = fixture.nativeElement.querySelectorAll(
      '[data-testid="btn-select-business"]',
    );
    selectButtons[1].click();

    expect(mockBusinessContext.selectBusiness).toHaveBeenCalledWith('biz-2');
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/dashboard']);
  });

  it('should trigger onboarding when "Registrar otro negocio" is clicked', () => {
    const newBtn = fixture.nativeElement.querySelector(
      '[data-testid="btn-create-another-business"]',
    ) as HTMLButtonElement;
    newBtn.click();

    expect(mockBusinessContext.startOnboarding).toHaveBeenCalled();
  });

  it('should disable selection buttons when offline', () => {
    connectivityService.setMockOnline(false);
    fixture.detectChanges();

    const selectButtons = fixture.nativeElement.querySelectorAll(
      '[data-testid="btn-select-business"]',
    );
    expect(selectButtons[0].disabled).toBe(true);
    expect(selectButtons[1].disabled).toBe(true);

    const banner = fixture.nativeElement.querySelector('.offline-warning-banner');
    expect(banner).not.toBeNull();
  });
});
