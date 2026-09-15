import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NzMessageService } from 'ng-zorro-antd/message';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ExclamationCircleOutline,
  LockOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';

import { BusinessSettingsPageComponent } from './business-settings-page.component';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { CurrentBusiness, Permission } from '../../../../core/business/current-business.model';

describe('BusinessSettingsPageComponent', () => {
  let component: BusinessSettingsPageComponent;
  let fixture: ComponentFixture<BusinessSettingsPageComponent>;

  let mockBusinessContext: {
    activeBusiness: ReturnType<typeof signal<CurrentBusiness | null>>;
    role: ReturnType<typeof signal<string | null>>;
    hasPermission: ReturnType<typeof vi.fn>;
    updateCurrentBusiness: ReturnType<typeof vi.fn>;
  };

  let mockMessageService: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };

  const initialBusiness: CurrentBusiness = {
    id: 'biz-1',
    name: 'Restaurante El Sol',
    currency: 'PEN',
    timezone: 'America/Lima',
    operating_mode: 'TEAM',
    role: 'OWNER',
    permissions: ['manage_business'] as Permission[],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  beforeEach(async () => {
    const activeBizSignal = signal<CurrentBusiness | null>(initialBusiness);
    mockBusinessContext = {
      activeBusiness: activeBizSignal,
      role: signal('OWNER'),
      hasPermission: vi.fn((p: Permission) => activeBizSignal()?.permissions.includes(p) ?? false),
      updateCurrentBusiness: vi.fn(),
    };

    mockMessageService = {
      success: vi.fn(),
      error: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BusinessSettingsPageComponent],
      providers: [
        provideNzIcons([ExclamationCircleOutline, LockOutline, SyncOutline]),
        { provide: BusinessContextService, useValue: mockBusinessContext },
        { provide: NzMessageService, useValue: mockMessageService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BusinessSettingsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should initialize form with active business values', () => {
    expect(component).toBeTruthy();
    expect(component.formName()).toBe('Restaurante El Sol');
    expect(component.formTimezone()).toBe('America/Lima');
    expect(component.formOperatingMode()).toBe('TEAM');
  });

  it('should display immutable currency PEN', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const currencyBox = compiled.querySelector('[data-testid="immutable-currency"]');
    expect(currencyBox).toBeTruthy();
    expect(currencyBox?.textContent).toContain('PEN');
    expect(currencyBox?.textContent).toContain('Sol Peruano');
  });

  it('should submit updated business settings', () => {
    const updatedBiz: CurrentBusiness = {
      ...initialBusiness,
      name: 'Restaurante El Sol Gourmet',
      timezone: 'America/Bogota',
      operating_mode: 'SOLO',
    };
    mockBusinessContext.updateCurrentBusiness.mockReturnValue(of(updatedBiz));

    component.formName.set('Restaurante El Sol Gourmet');
    component.formTimezone.set('America/Bogota');
    component.formOperatingMode.set('SOLO');
    component.saveSettings();
    expect(mockBusinessContext.updateCurrentBusiness).toHaveBeenCalledWith({
      name: 'Restaurante El Sol Gourmet',
      timezone: 'America/Bogota',
      operating_mode: 'SOLO',
      workflow_mode: 'FULL',
    });
    expect(mockMessageService.success).toHaveBeenCalledWith(
      'Configuración del negocio guardada exitosamente.'
    );
  });

  it('should allow updating workflow_mode to DIGITAL_ONLY', () => {
    mockBusinessContext.updateCurrentBusiness.mockReturnValue(of({
      ...initialBusiness,
      workflow_mode: 'DIGITAL_ONLY',
    }));

    component.formWorkflowMode.set('DIGITAL_ONLY');
    component.saveSettings();

    expect(mockBusinessContext.updateCurrentBusiness).toHaveBeenCalledWith({
      name: 'Restaurante El Sol',
      timezone: 'America/Lima',
      operating_mode: 'TEAM',
      workflow_mode: 'DIGITAL_ONLY',
    });
  });

  it('should validate that business name is not empty', () => {
    component.formName.set('   ');
    component.saveSettings();

    expect(mockBusinessContext.updateCurrentBusiness).not.toHaveBeenCalled();
    expect(component.errorMessage()).toBe('El nombre del negocio es obligatorio.');
  });

  it('should handle API error gracefully', () => {
    mockBusinessContext.updateCurrentBusiness.mockReturnValue(
      throwError(() => new Error('Server error'))
    );

    component.formName.set('Nuevo Nombre');
    component.saveSettings();

    expect(component.errorMessage()).toBeTruthy();
    expect(component.isSubmitting()).toBe(false);
  });

  it('should disable form controls if user does not have manage_business permission', () => {
    mockBusinessContext.activeBusiness.set({
      ...initialBusiness,
      permissions: [],
    });
    fixture.detectChanges();

    expect(component.canManageBusiness()).toBe(false);
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="btn-save-settings"]')).toBeNull();
    const nameInput = compiled.querySelector('#biz-name') as HTMLInputElement;
    expect(nameInput.disabled || nameInput.hasAttribute('disabled')).toBe(true);
  });
});
