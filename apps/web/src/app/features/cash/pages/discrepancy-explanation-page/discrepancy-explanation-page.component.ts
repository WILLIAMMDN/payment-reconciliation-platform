import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import { firstValueFrom } from 'rxjs';

import { ReconciliationStore } from '../../data-access/reconciliation.store';
import { ReconciliationAnomalyCardComponent } from '../../ui/reconciliation-anomaly-card/reconciliation-anomaly-card.component';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { formatReconciliationMoneyDisplay } from '../../domain/reconciliation.model';

@Component({
  selector: 'app-discrepancy-explanation-page',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    NzIconDirective,
    ReconciliationAnomalyCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './discrepancy-explanation-page.component.html',
  styleUrl: './discrepancy-explanation-page.component.css',
})
export class DiscrepancyExplanationPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly message = inject(NzMessageService);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly connectivity = inject(ConnectivityService);
  readonly store = inject(ReconciliationStore);

  readonly isOnline = this.connectivity.isOnline;
  readonly shiftId = signal<string>('');
  readonly shiftLoading = signal<boolean>(false);

  // Store signals exposed for template
  readonly runState = this.store.runState;
  readonly anomaliesState = this.store.anomaliesState;
  readonly latestRun = this.store.latestRun;
  readonly anomalies = this.store.anomalies;
  readonly isSubmitting = this.store.isSubmitting;
  readonly submitError = this.store.submitError;
  readonly loadError = this.store.loadError;
  readonly anomaliesError = this.store.anomaliesError;
  readonly errorCode = this.store.errorCode;
  readonly hasCompletedRun = this.store.hasCompletedRun;
  readonly totalAnomaliesCount = this.store.totalAnomaliesCount;
  readonly cashCloseDifference = this.store.cashCloseDifference;
  readonly snapshotCompletedAt = this.store.snapshotCompletedAt;

  // Safe summary copy (strictly non-causal)
  readonly summaryCopy = computed(() => {
    if (this.anomaliesState() === 'error') {
      return 'No pudimos cargar las situaciones detectadas.';
    }
    const count = this.totalAnomaliesCount();
    if (count === 0) {
      return 'Sin situaciones pendientes en este análisis.';
    }
    if (count === 1) {
      return 'Encontramos 1 posible situación para revisar.';
    }
    return `Encontramos ${count} posibles situaciones para revisar.`;
  });

  readonly formattedCashDifference = computed(() => {
    const diff = this.cashCloseDifference();
    if (!diff) return null;
    return formatReconciliationMoneyDisplay(diff);
  });

  ngOnInit(): void {
    void this.initialize();
  }

  async initialize(): Promise<void> {
    const routeShiftId = this.route.snapshot.paramMap.get('shiftId');
    let id = routeShiftId;

    if (!id) {
      const current = this.shiftContext.currentShift();
      if (current) {
        id = current.id;
      } else {
        try {
          const loaded = await firstValueFrom(this.shiftContext.loadCurrentShift());
          id = loaded?.id ?? null;
        } catch {
          id = null;
        }
      }
    }

    if (!id) {
      void this.router.navigate(['/cash']);
      return;
    }

    this.shiftId.set(id);
    await this.store.loadSnapshot(id);
  }

  async runAnalysis(): Promise<void> {
    const id = this.shiftId();
    if (!id) return;

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para analizar operaciones necesitas estar en línea.');
      return;
    }

    try {
      await this.store.executeReconciliation(id);
      this.message.success('Análisis de operaciones completado.');
    } catch {
      // Error message is set in store.submitError()
    }
  }

  retryLoad(): void {
    const id = this.shiftId();
    if (id) {
      void this.store.loadSnapshot(id);
    }
  }

  async retryAnomaliesLoad(): Promise<void> {
    const id = this.shiftId();
    if (id) {
      await this.store.loadAnomalies(id);
    }
  }
}
