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

import { BusinessContextService } from '../../../../core/business/business-context.service';
import { RegistersApiService } from '../../../../core/registers/registers-api.service';
import { BranchRead } from '../../../../core/registers/registers-http.models';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { StatusTagComponent } from '../../../../shared/ui/status-tag/status-tag.component';

@Component({
  selector: 'app-branches-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branches-list-page.component.html',
  styleUrl: './branches-list-page.component.css',
})
export class BranchesListPageComponent implements OnInit {
  private readonly businessContext = inject(BusinessContextService);
  private readonly registersApi = inject(RegistersApiService);
  private readonly message = inject(NzMessageService);

  readonly activeBusiness = this.businessContext.activeBusiness;
  readonly activeBusinessId = this.businessContext.activeBusinessId;

  // Permissions
  readonly canCreateBranch = computed(() =>
    this.businessContext.hasPermission('create_branch')
  );
  readonly canManageBranch = computed(() =>
    this.businessContext.hasPermission('manage_branch')
  );

  // State
  readonly branches = signal<readonly BranchRead[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Modal State (Create / Edit)
  readonly isModalOpen = signal<boolean>(false);
  readonly editingBranch = signal<BranchRead | null>(null);
  readonly formName = signal<string>('');
  readonly formAddress = signal<string>('');
  readonly formError = signal<string | null>(null);
  readonly isSubmitting = signal<boolean>(false);

  // Lifecycle Confirmation Modal State
  readonly statusChangeBranch = signal<BranchRead | null>(null);
  readonly statusChangeTarget = signal<'ACTIVE' | 'INACTIVE' | null>(null);
  readonly isChangingStatus = signal<boolean>(false);
  readonly statusChangeError = signal<string | null>(null);

  readonly branchesCount = computed(() => this.branches().length);
  readonly activeBranchesCount = computed(
    () => this.branches().filter((b) => b.status === 'ACTIVE').length
  );

  ngOnInit(): void {
    this.loadBranches();
  }

  loadBranches(): void {
    if (!this.activeBusinessId()) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.registersApi.listBranches().subscribe({
      next: (branches) => {
        this.branches.set(branches);
        this.isLoading.set(false);
      },
      error: (err: unknown) => {
        const msg = getApiErrorMessage(err, 'Error al cargar las sucursales.');
        this.errorMessage.set(msg);
        this.isLoading.set(false);
      },
    });
  }

  openCreateModal(): void {
    this.editingBranch.set(null);
    this.formName.set('');
    this.formAddress.set('');
    this.formError.set(null);
    this.isModalOpen.set(true);
  }

  openEditModal(branch: BranchRead): void {
    this.editingBranch.set(branch);
    this.formName.set(branch.name);
    this.formAddress.set(branch.address_text ?? '');
    this.formError.set(null);
    this.isModalOpen.set(true);
  }

  closeModal(): void {
    if (this.isSubmitting()) return;
    this.isModalOpen.set(false);
    this.editingBranch.set(null);
    this.formError.set(null);
  }

  submitModal(): void {
    const name = this.formName().trim();
    if (!name) {
      this.formError.set('El nombre de la sucursal es obligatorio.');
      return;
    }

    const address = this.formAddress().trim() || null;
    const editing = this.editingBranch();

    this.isSubmitting.set(true);
    this.formError.set(null);

    if (editing) {
      this.registersApi
        .updateBranch(editing.id, { name, address_text: address })
        .subscribe({
          next: (updated) => {
            this.branches.update((list) =>
              list.map((b) => (b.id === updated.id ? updated : b))
            );
            this.isSubmitting.set(false);
            this.isModalOpen.set(false);
            this.message.success('Sucursal actualizada correctamente.');
          },
          error: (err: unknown) => {
            const msg = getApiErrorMessage(err, 'Error al actualizar la sucursal.');
            this.formError.set(msg);
            this.isSubmitting.set(false);
          },
        });
    } else {
      this.registersApi.createBranch({ name, address_text: address }).subscribe({
        next: (created) => {
          this.branches.update((list) => [...list, created]);
          this.isSubmitting.set(false);
          this.isModalOpen.set(false);
          this.message.success('Sucursal creada exitosamente.');
        },
        error: (err: unknown) => {
          const msg = getApiErrorMessage(err, 'Error al crear la sucursal.');
          this.formError.set(msg);
          this.isSubmitting.set(false);
        },
      });
    }
  }

  openStatusModal(branch: BranchRead, target: 'ACTIVE' | 'INACTIVE'): void {
    this.statusChangeBranch.set(branch);
    this.statusChangeTarget.set(target);
    this.statusChangeError.set(null);
  }

  closeStatusModal(): void {
    if (this.isChangingStatus()) return;
    this.statusChangeBranch.set(null);
    this.statusChangeTarget.set(null);
    this.statusChangeError.set(null);
  }

  confirmStatusChange(): void {
    const branch = this.statusChangeBranch();
    const target = this.statusChangeTarget();
    if (!branch || !target) return;

    this.isChangingStatus.set(true);
    this.statusChangeError.set(null);

    const call$ =
      target === 'ACTIVE'
        ? this.registersApi.activateBranch(branch.id)
        : this.registersApi.deactivateBranch(branch.id);

    call$.subscribe({
      next: (updated) => {
        this.branches.update((list) =>
          list.map((b) => (b.id === updated.id ? updated : b))
        );
        this.isChangingStatus.set(false);
        this.statusChangeBranch.set(null);
        this.statusChangeTarget.set(null);
        const actionLabel = target === 'ACTIVE' ? 'activada' : 'desactivada';
        this.message.success(`Sucursal ${actionLabel} correctamente.`);
      },
      error: (err: unknown) => {
        const msg = getApiErrorMessage(
          err,
          target === 'INACTIVE'
            ? 'No se puede desactivar la sucursal. Verifica que no tenga cajas activas.'
            : 'Error al cambiar el estado de la sucursal.'
        );
        this.statusChangeError.set(msg);
        this.isChangingStatus.set(false);
      },
    });
  }
}
