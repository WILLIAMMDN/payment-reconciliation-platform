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
  BusinessOperatingMode,
} from '../../core/business/current-business.model';
import { IdempotencyTracker } from '../../core/idempotency/idempotency';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';
import { getApiErrorMessage } from '../../core/errors/api-error-mapper';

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

  readonly businessName = signal<string>('');
  readonly operatingMode = signal<BusinessOperatingMode>('SOLO');
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  private readonly idempotencyTracker = new IdempotencyTracker();
  private lastSubmittedPayload: string | null = null;

  readonly trimmedName = computed(() => this.businessName().trim());

  readonly isValid = computed(() => {
    const name = this.trimmedName();
    return name.length >= 1 && name.length <= 200;
  });

  selectMode(mode: BusinessOperatingMode): void {
    this.operatingMode.set(mode);
  }

  onModeKeydown(event: KeyboardEvent, mode: BusinessOperatingMode): void {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this.selectMode(mode);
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
    const currentPayload = JSON.stringify({ name, mode });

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
          currency: 'PEN',
          timezone: 'America/Lima',
        },
        idempotencyKey
      )
      .subscribe({
        next: () => {
          this.idempotencyTracker.reset();
          this.isSubmitting.set(false);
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
}
