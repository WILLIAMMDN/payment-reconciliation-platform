import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import {
  CaptureOrchestratorService,
} from '../../data-access/capture-orchestrator.service';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import {
  CaptureEntryContext,
  StoragePreservationError,
} from '../../domain/capture.model';
import { PaymentMethod } from '../../data-access/payments-http.models';
import {
  CaptureViewfinderComponent,
  ImageAcquiredEvent,
} from '../../ui/capture-viewfinder/capture-viewfinder.component';
import { CaptureResultCardComponent } from '../../ui/capture-result-card/capture-result-card.component';
import { CaptureSyncCoordinatorService } from '../../data-access/capture-sync-coordinator.service';

@Component({
  selector: 'app-payment-capture-page',
  standalone: true,
  imports: [
    CommonModule,
    NzIconDirective,
    CaptureViewfinderComponent,
    CaptureResultCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './payment-capture-page.component.html',
  styleUrl: './payment-capture-page.component.css',
})
export class PaymentCapturePageComponent implements OnInit {
  private readonly orchestrator = inject(CaptureOrchestratorService);
  private readonly syncCoordinator = inject(CaptureSyncCoordinatorService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly businessContext = inject(BusinessContextService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly message = inject(NzMessageService);

  readonly isOnline = this.connectivity.isOnline;
  readonly activeSession = this.orchestrator.currentSession;
  readonly pendingCount = this.orchestrator.pendingCount;
  readonly isSyncing = this.syncCoordinator.isSyncing;

  readonly captureError = signal<string | null>(null);
  readonly entryContext = signal<CaptureEntryContext>({ type: 'STANDALONE' });
  readonly defaultMethodHint = signal<PaymentMethod | undefined>(undefined);

  readonly hasActiveSession = computed(() => this.activeSession() !== null);

  ngOnInit(): void {
    void this.orchestrator.refreshPendingCount();

    // Check query params or navigation state for Sale context
    const qp = this.route.snapshot.queryParamMap;
    const saleId = qp.get('saleId');
    const methodParam = qp.get('method');

    let methodHint: PaymentMethod | undefined = undefined;
    if (methodParam === 'YAPE' || methodParam === 'PLIN' || methodParam === 'BANK_TRANSFER') {
      methodHint = methodParam as PaymentMethod;
      this.defaultMethodHint.set(methodHint);
    }

    if (saleId) {
      this.entryContext.set({
        type: 'SALE',
        saleId,
        saleNumber: qp.get('saleNumber') || undefined,
        totalAmount: qp.get('totalAmount') || undefined,
        currency: qp.get('currency') || 'PEN',
        methodHint,
        paymentId: qp.get('paymentId') || undefined,
      });
    } else {
      this.entryContext.set({
        type: 'STANDALONE',
        methodHint,
      });
    }
  }

  async onImageAcquired(event: ImageAcquiredEvent): Promise<void> {
    this.captureError.set(null);

    const context = this.entryContext();
    const resolvedContext: CaptureEntryContext =
      context.type === 'SALE'
        ? {
            ...context,
            methodHint: event.methodHint ?? context.methodHint,
          }
        : {
            type: 'STANDALONE',
            methodHint: event.methodHint,
          };

    try {
      await this.orchestrator.processCapture(
        event.file,
        event.source,
        resolvedContext
      );
    } catch (err: unknown) {
      if (err instanceof StoragePreservationError) {
        this.captureError.set(
          `Error de almacenamiento local: ${err.message}. La captura no pudo ser guardada de forma duradera.`
        );
        this.message.error(err.message);
      } else {
        const msg = (err as Error)?.message || 'Error inesperado al capturar el comprobante.';
        this.captureError.set(msg);
        this.message.error(msg);
      }
    }
  }

  onCaptureAnother(): void {
    this.captureError.set(null);
    this.orchestrator.clearSession();
  }

  onFinish(): void {
    const context = this.entryContext();
    this.orchestrator.clearSession();

    if (context.type === 'SALE') {
      this.router.navigate(['/sales', context.saleId]);
    } else {
      this.router.navigate(['/payments']);
    }
  }

  onCancel(): void {
    this.onFinish();
  }

  async onUpdateData(corrections: {
    readonly amount?: string;
    readonly method?: PaymentMethod;
    readonly operationCode?: string;
    readonly recipient?: string;
  }): Promise<void> {
    const session = this.activeSession();
    if (!session) return;

    await this.orchestrator.updateCaptureData(session.clientCaptureId, corrections);
    this.message.success('Datos actualizados correctamente.');
  }
}
