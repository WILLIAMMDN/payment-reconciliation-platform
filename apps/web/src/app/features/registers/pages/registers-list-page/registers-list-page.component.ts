import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import { forkJoin } from 'rxjs';

import { BusinessContextService } from '../../../../core/business/business-context.service';
import { RegistersApiService } from '../../../../core/registers/registers-api.service';
import {
  BranchRead,
  RegisterRead,
} from '../../../../core/registers/registers-http.models';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { StatusTagComponent } from '../../../../shared/ui/status-tag/status-tag.component';

@Component({
  selector: 'app-registers-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './registers-list-page.component.html',
  styleUrl: './registers-list-page.component.css',
})
export class RegistersListPageComponent implements OnInit {
  private readonly businessContext = inject(BusinessContextService);
  private readonly registersApi = inject(RegistersApiService);
  private readonly message = inject(NzMessageService);

  readonly activeBusiness = this.businessContext.activeBusiness;
  readonly activeBusinessId = this.businessContext.activeBusinessId;

  // Permissions
  readonly canCreateRegister = computed(() =>
    this.businessContext.hasPermission('create_register')
  );
  readonly canManageRegister = computed(() =>
    this.businessContext.hasPermission('manage_register')
  );

  // Main state
  readonly registers = signal<readonly RegisterRead[]>([]);
  readonly branches = signal<readonly BranchRead[]>([]);
  readonly selectedBranchFilter = signal<string | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Active branches available for register creation
  readonly activeBranches = computed(() =>
    this.branches().filter((b) => b.status === 'ACTIVE')
  );

  // Filtered registers
  readonly filteredRegisters = computed(() => {
    const filter = this.selectedBranchFilter();
    if (!filter) return this.registers();
    return this.registers().filter((r) => r.branch_id === filter);
  });

  readonly totalRegistersCount = computed(() => this.registers().length);
  readonly activeRegistersCount = computed(
    () => this.registers().filter((r) => r.status === 'ACTIVE').length
  );

  // Create / Edit Modal State
  readonly isModalOpen = signal<boolean>(false);
  readonly editingRegister = signal<RegisterRead | null>(null);
  readonly formName = signal<string>('');
  readonly formCode = signal<string>('');
  readonly formBranchId = signal<string>('');
  readonly formError = signal<string | null>(null);
  readonly isSubmitting = signal<boolean>(false);

  // Status Change Modal State
  readonly statusChangeRegister = signal<RegisterRead | null>(null);
  readonly statusChangeTarget = signal<'ACTIVE' | 'INACTIVE' | null>(null);
  readonly isChangingStatus = signal<boolean>(false);
  readonly statusChangeError = signal<string | null>(null);

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    if (!this.activeBusinessId()) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      branches: this.registersApi.listBranches(),
      registers: this.registersApi.listRegisters(),
    }).subscribe({
      next: ({ branches, registers }) => {
        this.branches.set(branches);
        this.registers.set(registers);
        this.isLoading.set(false);
      },
      error: (err: unknown) => {
        const msg = getApiErrorMessage(err, 'Error al cargar cajas y sucursales.');
        this.errorMessage.set(msg);
        this.isLoading.set(false);
      },
    });
  }

  getBranchName(branchId: string): string {
    const branch = this.branches().find((b) => b.id === branchId);
    return branch ? branch.name : 'Sucursal no encontrada';
  }

  setBranchFilter(branchId: string | null): void {
    this.selectedBranchFilter.set(branchId);
  }

  openCreateModal(): void {
    this.editingRegister.set(null);
    this.formName.set('');
    this.formCode.set('');
    // Default to the first active branch if available
    const active = this.activeBranches();
    this.formBranchId.set(active.length > 0 ? active[0].id : '');
    this.formError.set(null);
    this.isModalOpen.set(true);
  }

  openEditModal(register: RegisterRead): void {
    this.editingRegister.set(register);
    this.formName.set(register.name);
    this.formCode.set(register.code);
    this.formBranchId.set(register.branch_id);
    this.formError.set(null);
    this.isModalOpen.set(true);
  }

  closeModal(): void {
    if (this.isSubmitting()) return;
    this.isModalOpen.set(false);
    this.editingRegister.set(null);
    this.formError.set(null);
  }

  submitModal(): void {
    const name = this.formName().trim();
    const code = this.formCode().trim().toUpperCase();
    const branchId = this.formBranchId();
    const editing = this.editingRegister();

    if (!name) {
      this.formError.set('El nombre de la caja es obligatorio.');
      return;
    }

    if (!code) {
      this.formError.set('El código de la caja es obligatorio (ej. CAJA-01).');
      return;
    }

    this.isSubmitting.set(true);
    this.formError.set(null);

    if (editing) {
      this.registersApi
        .updateRegister(editing.id, { name, code })
        .subscribe({
          next: (updated) => {
            this.registers.update((list) =>
              list.map((r) => (r.id === updated.id ? updated : r))
            );
            this.isSubmitting.set(false);
            this.isModalOpen.set(false);
            this.message.success('Caja actualizada correctamente.');
          },
          error: (err: unknown) => {
            const msg = getApiErrorMessage(err, 'Error al actualizar la caja.');
            this.formError.set(msg);
            this.isSubmitting.set(false);
          },
        });
    } else {
      if (!branchId) {
        this.formError.set('Debes seleccionar una sucursal activa.');
        this.isSubmitting.set(false);
        return;
      }

      this.registersApi
        .createRegister({ branch_id: branchId, name, code })
        .subscribe({
          next: (created) => {
            this.registers.update((list) => [...list, created]);
            this.isSubmitting.set(false);
            this.isModalOpen.set(false);
            this.message.success('Caja registradora creada exitosamente.');
          },
          error: (err: unknown) => {
            const msg = getApiErrorMessage(err, 'Error al registrar la caja.');
            this.formError.set(msg);
            this.isSubmitting.set(false);
          },
        });
    }
  }

  openStatusModal(register: RegisterRead, target: 'ACTIVE' | 'INACTIVE'): void {
    this.statusChangeRegister.set(register);
    this.statusChangeTarget.set(target);
    this.statusChangeError.set(null);
  }

  closeStatusModal(): void {
    if (this.isChangingStatus()) return;
    this.statusChangeRegister.set(null);
    this.statusChangeTarget.set(null);
    this.statusChangeError.set(null);
  }

  confirmStatusChange(): void {
    const register = this.statusChangeRegister();
    const target = this.statusChangeTarget();
    if (!register || !target) return;

    this.isChangingStatus.set(true);
    this.statusChangeError.set(null);

    const call$ =
      target === 'ACTIVE'
        ? this.registersApi.activateRegister(register.id)
        : this.registersApi.deactivateRegister(register.id);

    call$.subscribe({
      next: (updated) => {
        this.registers.update((list) =>
          list.map((r) => (r.id === updated.id ? updated : r))
        );
        this.isChangingStatus.set(false);
        this.statusChangeRegister.set(null);
        this.statusChangeTarget.set(null);
        const actionLabel = target === 'ACTIVE' ? 'activada' : 'desactivada';
        this.message.success(`Caja ${actionLabel} correctamente.`);
      },
      error: (err: unknown) => {
        const msg = getApiErrorMessage(
          err,
          target === 'INACTIVE'
            ? 'No se puede desactivar la caja mientras tenga un turno abierto.'
            : 'Error al activar la caja. Verifica que su sucursal esté activa.'
        );
        this.statusChangeError.set(msg);
        this.isChangingStatus.set(false);
      },
    });
  }
}
