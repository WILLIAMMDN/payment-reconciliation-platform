import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { ReconciliationAnomalyRead } from '../../data-access/reconciliation-http.models';
import {
  AnomalyParsedDetails,
  parseAnomalyForDisplay,
} from '../../domain/reconciliation.model';
import { ActiveBusinessState } from '../../../../core/business/active-business-state.service';
import { ReconciliationStore } from '../../data-access/reconciliation.store';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';

@Component({
  selector: 'app-reconciliation-anomaly-card',
  standalone: true,
  imports: [RouterLink, DatePipe, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reconciliation-anomaly-card.component.html',
  styleUrl: './reconciliation-anomaly-card.component.css',
})
export class ReconciliationAnomalyCardComponent {
  private readonly businessState = inject(ActiveBusinessState);
  private readonly store = inject(ReconciliationStore);
  private readonly message = inject(NzMessageService);
  private readonly connectivity = inject(ConnectivityService);

  readonly anomaly = input.required<ReconciliationAnomalyRead>();
  readonly shiftId = input<string>();

  // Interactive inline resolution state
  readonly isResolvingFormOpen = signal<boolean>(false);
  readonly reasonText = signal<string>('');
  readonly isSubmitting = signal<boolean>(false);
  readonly resolutionError = signal<string | null>(null);

  readonly parsed = computed<AnomalyParsedDetails>(() =>
    parseAnomalyForDisplay(this.anomaly())
  );

  readonly canReviewEvidence = computed(() =>
    this.businessState.hasPermission('review_payment_evidence')
  );

  readonly canResolveAnomaly = computed(() => {
    const p = this.parsed();
    if (p.isResolved) return false;
    return this.businessState.hasPermission('resolve_reconciliation_anomaly');
  });

  readonly hasEvidenceReviewLink = computed(() => {
    const p = this.parsed();
    return Boolean(p.paymentId && p.evidenceId && this.canReviewEvidence());
  });

  openResolutionForm(): void {
    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para resolver situaciones necesitas estar en línea.');
      return;
    }
    this.resolutionError.set(null);
    this.isResolvingFormOpen.set(true);
  }

  closeResolutionForm(): void {
    this.isResolvingFormOpen.set(false);
    this.reasonText.set('');
    this.resolutionError.set(null);
  }

  async submitResolution(): Promise<void> {
    const shift = this.shiftId() || this.store.currentShiftId();
    if (!shift) {
      this.resolutionError.set('No se identificó el turno correspondiente.');
      return;
    }

    const trimmed = this.reasonText().trim();
    if (trimmed.length < 3) {
      this.resolutionError.set('El motivo debe tener al menos 3 caracteres.');
      return;
    }
    if (trimmed.length > 500) {
      this.resolutionError.set('El motivo no puede exceder los 500 caracteres.');
      return;
    }

    this.isSubmitting.set(true);
    this.resolutionError.set(null);

    try {
      const ok = await this.store.resolveAnomaly(shift, this.anomaly().id, trimmed);
      if (ok) {
        this.message.success('Situación resuelta exitosamente.');
        this.closeResolutionForm();
      } else {
        this.resolutionError.set(
          this.store.resolutionError() ?? 'Error al registrar la resolución.'
        );
      }
    } catch {
      this.resolutionError.set('Error inesperado al registrar la resolución.');
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
