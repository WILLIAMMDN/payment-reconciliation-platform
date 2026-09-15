import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NzMessageService } from 'ng-zorro-antd/message';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  PlusOutline,
  ExclamationCircleOutline,
  SyncOutline,
  AppstoreOutline,
  ShopOutline,
  EditOutline,
  StopOutline,
  CheckCircleOutline,
  CloseOutline,
} from '@ant-design/icons-angular/icons';

import { RegistersListPageComponent } from './registers-list-page.component';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { RegistersApiService } from '../../../../core/registers/registers-api.service';
import {
  BranchRead,
  RegisterRead,
} from '../../../../core/registers/registers-http.models';
import { CurrentBusiness, Permission } from '../../../../core/business/current-business.model';

describe('RegistersListPageComponent', () => {
  let component: RegistersListPageComponent;
  let fixture: ComponentFixture<RegistersListPageComponent>;

  const mockBranch1: BranchRead = {
    id: 'branch-1',
    business_id: 'biz-1',
    name: 'Sede Principal',
    address_text: 'Av. Larco 100',
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const mockRegister1: RegisterRead = {
    id: 'reg-1',
    business_id: 'biz-1',
    branch_id: 'branch-1',
    name: 'Caja 01',
    code: 'CAJA-01',
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const mockRegister2: RegisterRead = {
    id: 'reg-2',
    business_id: 'biz-1',
    branch_id: 'branch-1',
    name: 'Caja 02',
    code: 'CAJA-02',
    status: 'INACTIVE',
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
  };

  let mockBusinessContext: {
    activeBusiness: ReturnType<typeof signal<CurrentBusiness | null>>;
    activeBusinessId: ReturnType<typeof signal<string | null>>;
    hasPermission: ReturnType<typeof vi.fn>;
  };

  let mockRegistersApi: {
    listBranches: ReturnType<typeof vi.fn>;
    listRegisters: ReturnType<typeof vi.fn>;
    createRegister: ReturnType<typeof vi.fn>;
    updateRegister: ReturnType<typeof vi.fn>;
    activateRegister: ReturnType<typeof vi.fn>;
    deactivateRegister: ReturnType<typeof vi.fn>;
  };

  let mockMessageService: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockBusinessContext = {
      activeBusiness: signal({
        id: 'biz-1',
        name: 'Restaurante El Sol',
        currency: 'PEN',
        timezone: 'America/Lima',
        operating_mode: 'TEAM',
        role: 'OWNER',
        permissions: ['create_register', 'view_register', 'manage_register'] as Permission[],
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      activeBusinessId: signal('biz-1'),
      hasPermission: vi.fn(() => true),
    };

    mockRegistersApi = {
      listBranches: vi.fn().mockReturnValue(of([mockBranch1])),
      listRegisters: vi.fn().mockReturnValue(of([mockRegister1, mockRegister2])),
      createRegister: vi.fn(),
      updateRegister: vi.fn(),
      activateRegister: vi.fn(),
      deactivateRegister: vi.fn(),
    };

    mockMessageService = {
      success: vi.fn(),
      error: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [RegistersListPageComponent],
      providers: [
        provideNzIcons([
          PlusOutline,
          ExclamationCircleOutline,
          SyncOutline,
          AppstoreOutline,
          ShopOutline,
          EditOutline,
          StopOutline,
          CheckCircleOutline,
          CloseOutline,
        ]),
        { provide: BusinessContextService, useValue: mockBusinessContext },
        { provide: RegistersApiService, useValue: mockRegistersApi },
        { provide: NzMessageService, useValue: mockMessageService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RegistersListPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should load branches and registers on init', () => {
    expect(component).toBeTruthy();
    expect(mockRegistersApi.listBranches).toHaveBeenCalled();
    expect(mockRegistersApi.listRegisters).toHaveBeenCalled();
    expect(component.registers().length).toBe(2);
    expect(component.branches().length).toBe(1);
    expect(component.getBranchName('branch-1')).toBe('Sede Principal');
  });

  it('should filter registers by branch', () => {
    component.setBranchFilter('branch-1');
    expect(component.filteredRegisters().length).toBe(2);

    component.setBranchFilter('non-existent');
    expect(component.filteredRegisters().length).toBe(0);

    component.setBranchFilter(null);
    expect(component.filteredRegisters().length).toBe(2);
  });

  it('should open create modal with default branch', () => {
    component.openCreateModal();
    expect(component.isModalOpen()).toBe(true);
    expect(component.editingRegister()).toBeNull();
    expect(component.formBranchId()).toBe('branch-1');
    expect(component.formName()).toBe('');
    expect(component.formCode()).toBe('');
  });

  it('should create a register successfully', () => {
    const newReg: RegisterRead = {
      id: 'reg-3',
      business_id: 'biz-1',
      branch_id: 'branch-1',
      name: 'Caja 03',
      code: 'CAJA-03',
      status: 'ACTIVE',
      created_at: '2026-01-03T00:00:00Z',
      updated_at: '2026-01-03T00:00:00Z',
    };
    mockRegistersApi.createRegister.mockReturnValue(of(newReg));

    component.openCreateModal();
    component.formBranchId.set('branch-1');
    component.formCode.set('CAJA-03');
    component.formName.set('Caja 03');
    component.submitModal();

    expect(mockRegistersApi.createRegister).toHaveBeenCalledWith({
      branch_id: 'branch-1',
      name: 'Caja 03',
      code: 'CAJA-03',
    });
    expect(component.isModalOpen()).toBe(false);
    expect(component.registers().some((r) => r.id === 'reg-3')).toBe(true);
    expect(mockMessageService.success).toHaveBeenCalledWith('Caja registradora creada exitosamente.');
  });

  it('should open edit modal and update name and code', () => {
    const updated: RegisterRead = {
      ...mockRegister1,
      name: 'Caja 01 Principal',
      code: 'CAJA-01P',
    };
    mockRegistersApi.updateRegister.mockReturnValue(of(updated));

    component.openEditModal(mockRegister1);
    expect(component.isModalOpen()).toBe(true);
    expect(component.editingRegister()?.id).toBe('reg-1');

    component.formName.set('Caja 01 Principal');
    component.formCode.set('CAJA-01P');
    component.submitModal();

    expect(mockRegistersApi.updateRegister).toHaveBeenCalledWith('reg-1', {
      name: 'Caja 01 Principal',
      code: 'CAJA-01P',
    });
    expect(component.isModalOpen()).toBe(false);
    expect(component.registers().find((r) => r.id === 'reg-1')?.name).toBe('Caja 01 Principal');
    expect(mockMessageService.success).toHaveBeenCalledWith('Caja actualizada correctamente.');
  });

  it('should activate an inactive register', () => {
    const activated: RegisterRead = { ...mockRegister2, status: 'ACTIVE' };
    mockRegistersApi.activateRegister.mockReturnValue(of(activated));

    component.openStatusModal(mockRegister2, 'ACTIVE');
    component.confirmStatusChange();

    expect(mockRegistersApi.activateRegister).toHaveBeenCalledWith('reg-2');
    expect(component.registers().find((r) => r.id === 'reg-2')?.status).toBe('ACTIVE');
    expect(mockMessageService.success).toHaveBeenCalledWith('Caja activada correctamente.');
  });

  it('should deactivate an active register and handle open shift conflict error', () => {
    mockRegistersApi.deactivateRegister.mockReturnValue(
      throwError(() => ({
        status: 409,
        error: { detail: 'Cannot deactivate register with open shift' },
      }))
    );

    component.openStatusModal(mockRegister1, 'INACTIVE');
    component.confirmStatusChange();

    expect(mockRegistersApi.deactivateRegister).toHaveBeenCalledWith('reg-1');
    expect(component.statusChangeError()).toContain('No se puede desactivar la caja mientras tenga un turno abierto');
    expect(component.registers().find((r) => r.id === 'reg-1')?.status).toBe('ACTIVE');
  });

  it('should hide mutation buttons when user does not have manage_register', () => {
    mockBusinessContext.hasPermission.mockImplementation((p: string) => {
      if (p === 'view_register') return true;
      return false;
    });

    fixture = TestBed.createComponent(RegistersListPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.canCreateRegister()).toBe(false);
    expect(component.canManageRegister()).toBe(false);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="btn-create-register"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="btn-edit-register-reg-1"]')).toBeNull();
  });
});
