import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { BusinessContextService } from '../../core/business/business-context.service';
import {
  BusinessCreateResponse,
  BusinessOperatingMode,
  BusinessWorkflowMode,
} from '../../core/business/current-business.model';
import { IdempotencyTracker } from '../../core/idempotency/idempotency';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { getApiErrorMessage } from '../../core/errors/api-error-mapper';

export type OnboardingStep = 1 | 2 | 3 | 4 | 5;

@Component({
  selector: 'app-business-onboarding',
  standalone: true,
  imports: [FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business-onboarding.component.html',
  styleUrl: './business-onboarding.component.css',
})
export class BusinessOnboardingComponent {
  private readonly businessContext = inject(BusinessContextService);
  private readonly connectivity = inject(ConnectivityService);

  readonly isOnline = this.connectivity.isOnline;
  readonly availableBusinesses = this.businessContext.availableBusinesses;

  // Step 1 = Overview (1 de 4)
  // Step 2 = Solo o equipo (2 de 4)
  // Step 3 = Uso de Qadra (3 de 4)
  // Step 4 = Datos negocio (4 de 4)
  // Step 5 = Listo
  readonly currentStep = signal<OnboardingStep>(1);

  readonly businessName = signal<string>('');
  readonly operatingMode = signal<BusinessOperatingMode>('SOLO');
  readonly workflowMode = signal<BusinessWorkflowMode>('FULL');
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly createdBusiness = signal<BusinessCreateResponse | null>(null);

  private readonly idempotencyTracker = new IdempotencyTracker();
  private lastSubmittedPayload: string | null = null;

  readonly trimmedName = computed(() => this.businessName().trim());

  readonly isValid = computed(() => {
    const name = this.trimmedName();
    return name.length >= 1 && name.length <= 200;
  });

  startConfig(): void {
    this.currentStep.set(2);
  }

  selectMode(mode: BusinessOperatingMode): void {
    this.operatingMode.set(mode);
  }

  onModeKeydown(event: KeyboardEvent, mode: BusinessOperatingMode): void {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this.selectMode(mode);
    }
  }

  goToWorkflowStep(): void {
    this.currentStep.set(3);
  }

  selectWorkflowMode(mode: BusinessWorkflowMode): void {
    this.workflowMode.set(mode);
  }

  onWorkflowKeydown(event: KeyboardEvent, mode: BusinessWorkflowMode): void {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this.selectWorkflowMode(mode);
    }
  }

  goToDetailsStep(): void {
    this.currentStep.set(4);
  }

  goToPreviousStep(): void {
    const s = this.currentStep();
    if (s === 2) {
      this.currentStep.set(1);
    } else if (s === 3) {
      this.currentStep.set(2);
    } else if (s === 4) {
      this.currentStep.set(3);
    } else if (s === 1 && this.availableBusinesses().length > 0) {
      this.cancelToSelection();
    }
  }

  cancelToSelection(): void {
    if (this.availableBusinesses().length > 0) {
      this.businessContext.openBusinessSelector();
    }
  }

  submitOnboarding(): void {
    if (!this.isValid() || this.isSubmitting()) {
      return;
    }

    if (!this.isOnline()) {
      this.errorMessage.set(
        'Sin conexión. Para registrar tu negocio necesitas estar en línea.'
      );
      return;
    }

    const name = this.trimmedName();
    const mode = this.operatingMode();
    const workflow = this.workflowMode();
    const currentPayload = JSON.stringify({ name, mode, workflow });

    // Idempotency: Reuse key on network retry of same input, refresh key on form change
    const idempotencyKey =
      this.lastSubmittedPayload === currentPayload
        ? this.idempotencyTracker.getKeyForRetry()
        : this.idempotencyTracker.refreshKey();

    this.lastSubmittedPayload = currentPayload;
    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    this.businessContext
      .createBusiness(
        {
          name,
          operating_mode: mode,
          workflow_mode: workflow,
          currency: 'PEN',
          timezone: 'America/Lima',
        },
        idempotencyKey,
        false
      )
      .subscribe({
        next: (created) => {
          this.idempotencyTracker.reset();
          this.isSubmitting.set(false);
          this.createdBusiness.set(created);
          this.currentStep.set(5);
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          const message = getApiErrorMessage(
            err,
            'Error al registrar el negocio. Intenta nuevamente.'
          );
          this.errorMessage.set(message);
        },
      });
  }

  enterBusiness(): void {
    this.businessContext.enterActiveBusiness();
  }
}
