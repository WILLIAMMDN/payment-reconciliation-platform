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
  ShopOutline,
  EditOutline,
  StopOutline,
  CheckCircleOutline,
  CloseOutline,
} from '@ant-design/icons-angular/icons';

import { BranchesListPageComponent } from './branches-list-page.component';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { RegistersApiService } from '../../../../core/registers/registers-api.service';
import { BranchRead } from '../../../../core/registers/registers-http.models';
import { CurrentBusiness, Permission } from '../../../../core/business/current-business.model';

describe('BranchesListPageComponent', () => {
  let component: BranchesListPageComponent;
  let fixture: ComponentFixture<BranchesListPageComponent>;

  const mockBranch1: BranchRead = {
    id: 'branch-1',
    business_id: 'biz-1',
    name: 'Sede Central',
    address_text: 'Av. Arequipa 123',
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const mockBranch2: BranchRead = {
    id: 'branch-2',
    business_id: 'biz-1',
    name: 'Sede Norte',
    address_text: null,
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
    createBranch: ReturnType<typeof vi.fn>;
    updateBranch: ReturnType<typeof vi.fn>;
    activateBranch: ReturnType<typeof vi.fn>;
    deactivateBranch: ReturnType<typeof vi.fn>;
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
        permissions: ['create_branch', 'view_branch', 'manage_branch'] as Permission[],
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      activeBusinessId: signal('biz-1'),
      hasPermission: vi.fn(() => true),
    };

    mockRegistersApi = {
      listBranches: vi.fn().mockReturnValue(of([mockBranch1, mockBranch2])),
      createBranch: vi.fn(),
      updateBranch: vi.fn(),
      activateBranch: vi.fn(),
      deactivateBranch: vi.fn(),
    };

    mockMessageService = {
      success: vi.fn(),
      error: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BranchesListPageComponent],
      providers: [
        provideNzIcons([
          PlusOutline,
          ExclamationCircleOutline,
          SyncOutline,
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

    fixture = TestBed.createComponent(BranchesListPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and load branches on init', () => {
    expect(component).toBeTruthy();
    expect(mockRegistersApi.listBranches).toHaveBeenCalled();
    expect(component.branches().length).toBe(2);
    expect(component.branches()[0].name).toBe('Sede Central');
  });

  it('should display empty state when no branches exist', () => {
    mockRegistersApi.listBranches.mockReturnValue(of([]));
    component.loadBranches();
    fixture.detectChanges();

    expect(component.branches().length).toBe(0);
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="branches-empty"]')).toBeTruthy();
  });

  it('should open create modal and reset fields', () => {
    component.openCreateModal();
    expect(component.isModalOpen()).toBe(true);
    expect(component.editingBranch()).toBeNull();
    expect(component.formName()).toBe('');
  });

  it('should create a branch successfully', () => {
    const newBranch: BranchRead = {
      id: 'branch-3',
      business_id: 'biz-1',
      name: 'Nueva Sede',
      address_text: 'Calle Los Pinos 456',
      status: 'ACTIVE',
      created_at: '2026-01-03T00:00:00Z',
      updated_at: '2026-01-03T00:00:00Z',
    };
    mockRegistersApi.createBranch.mockReturnValue(of(newBranch));

    component.openCreateModal();
    component.formName.set('Nueva Sede');
    component.formAddress.set('Calle Los Pinos 456');
    component.submitModal();

    expect(mockRegistersApi.createBranch).toHaveBeenCalledWith({
      name: 'Nueva Sede',
      address_text: 'Calle Los Pinos 456',
    });
    expect(component.isModalOpen()).toBe(false);
    expect(component.branches().some((b) => b.id === 'branch-3')).toBe(true);
    expect(mockMessageService.success).toHaveBeenCalledWith('Sucursal creada exitosamente.');
  });

  it('should open edit modal and update a branch', () => {
    const updatedBranch: BranchRead = {
      ...mockBranch1,
      name: 'Sede Central Renombrada',
      address_text: 'Av. Arequipa 999',
    };
    mockRegistersApi.updateBranch.mockReturnValue(of(updatedBranch));

    component.openEditModal(mockBranch1);
    expect(component.isModalOpen()).toBe(true);
    expect(component.editingBranch()?.id).toBe('branch-1');
    expect(component.formName()).toBe('Sede Central');

    component.formName.set('Sede Central Renombrada');
    component.formAddress.set('Av. Arequipa 999');
    component.submitModal();

    expect(mockRegistersApi.updateBranch).toHaveBeenCalledWith('branch-1', {
      name: 'Sede Central Renombrada',
      address_text: 'Av. Arequipa 999',
    });
    expect(component.isModalOpen()).toBe(false);
    const found = component.branches().find((b) => b.id === 'branch-1');
    expect(found?.name).toBe('Sede Central Renombrada');
    expect(mockMessageService.success).toHaveBeenCalledWith('Sucursal actualizada correctamente.');
  });

  it('should activate an inactive branch', () => {
    const activated: BranchRead = { ...mockBranch2, status: 'ACTIVE' };
    mockRegistersApi.activateBranch.mockReturnValue(of(activated));

    component.openStatusModal(mockBranch2, 'ACTIVE');
    expect(component.statusChangeBranch()?.id).toBe('branch-2');
    expect(component.statusChangeTarget()).toBe('ACTIVE');

    component.confirmStatusChange();

    expect(mockRegistersApi.activateBranch).toHaveBeenCalledWith('branch-2');
    expect(component.statusChangeBranch()).toBeNull();
    const found = component.branches().find((b) => b.id === 'branch-2');
    expect(found?.status).toBe('ACTIVE');
    expect(mockMessageService.success).toHaveBeenCalledWith('Sucursal activada correctamente.');
  });

  it('should deactivate an active branch and handle active registers error', () => {
    mockRegistersApi.deactivateBranch.mockReturnValue(
      throwError(() => ({
        status: 409,
        error: { detail: 'Cannot deactivate branch with active registers' },
      }))
    );

    component.openStatusModal(mockBranch1, 'INACTIVE');
    component.confirmStatusChange();

    expect(mockRegistersApi.deactivateBranch).toHaveBeenCalledWith('branch-1');
    expect(component.statusChangeError()).toContain('No se puede desactivar la sucursal');
    expect(component.branches().find((b) => b.id === 'branch-1')?.status).toBe('ACTIVE');
  });

  it('should hide mutation buttons when user is WORKER without manage_branch', () => {
    mockBusinessContext.hasPermission.mockImplementation((p: string) => {
      if (p === 'view_branch') return true;
      return false;
    });

    fixture = TestBed.createComponent(BranchesListPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.canCreateBranch()).toBe(false);
    expect(component.canManageBranch()).toBe(false);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="btn-create-branch"]')).toBeNull();
    expect(compiled.querySelector('[data-testid="btn-edit-branch-branch-1"]')).toBeNull();
  });
});
