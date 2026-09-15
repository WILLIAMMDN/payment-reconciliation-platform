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
import {
  BusinessOperatingMode,
  BusinessWorkflowMode,
} from '../../../../core/business/current-business.model';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';

@Component({
  selector: 'app-business-settings-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business-settings-page.component.html',
  styleUrl: './business-settings-page.component.css',
})
export class BusinessSettingsPageComponent implements OnInit {
  private readonly businessContext = inject(BusinessContextService);
  private readonly message = inject(NzMessageService);

  readonly activeBusiness = this.businessContext.activeBusiness;
  readonly role = this.businessContext.role;

  readonly canManageBusiness = computed(() =>
    this.businessContext.hasPermission('manage_business')
  );

  // Form signals
  readonly formName = signal<string>('');
  readonly formTimezone = signal<string>('America/Lima');
  readonly formOperatingMode = signal<BusinessOperatingMode>('TEAM');
  readonly formWorkflowMode = signal<BusinessWorkflowMode>('FULL');

  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly availableTimezones = [
    { value: 'America/Lima', label: 'Lima (UTC-5)' },
    { value: 'America/Bogota', label: 'Bogotá (UTC-5)' },
    { value: 'America/Santiago', label: 'Santiago (UTC-4)' },
    { value: 'America/Mexico_City', label: 'Ciudad de México (UTC-6)' },
    { value: 'UTC', label: 'UTC Universal' },
  ];

  ngOnInit(): void {
    this.initForm();
  }

  initForm(): void {
    const biz = this.activeBusiness();
    if (biz) {
      this.formName.set(biz.name);
      this.formTimezone.set(biz.timezone || 'America/Lima');
      this.formOperatingMode.set(biz.operating_mode || 'TEAM');
      this.formWorkflowMode.set(biz.workflow_mode || 'FULL');
    }
  }

  saveSettings(): void {
    const name = this.formName().trim();
    if (!name) {
      this.errorMessage.set('El nombre del negocio es obligatorio.');
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    this.businessContext
      .updateCurrentBusiness({
        name,
        timezone: this.formTimezone(),
        operating_mode: this.formOperatingMode(),
        workflow_mode: this.formWorkflowMode(),
      })
      .subscribe({
        next: () => {
          this.isSubmitting.set(false);
          this.message.success('Configuración del negocio guardada exitosamente.');
        },
        error: (err: unknown) => {
          const msg = getApiErrorMessage(err, 'Error al guardar la configuración.');
          this.errorMessage.set(msg);
          this.isSubmitting.set(false);
        },
      });
  }
}
