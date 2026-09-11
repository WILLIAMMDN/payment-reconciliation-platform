import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzTagComponent } from 'ng-zorro-antd/tag';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { ReconciliationAnomalyRead } from '../../data-access/reconciliation-http.models';
import {
  AnomalyParsedDetails,
  parseAnomalyForDisplay,
} from '../../domain/reconciliation.model';
import { ActiveBusinessState } from '../../../../core/business/active-business-state.service';

@Component({
  selector: 'app-reconciliation-anomaly-card',
  standalone: true,
  imports: [RouterLink, NzTagComponent, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reconciliation-anomaly-card.component.html',
  styleUrl: './reconciliation-anomaly-card.component.css',
})
export class ReconciliationAnomalyCardComponent {
  private readonly businessState = inject(ActiveBusinessState);

  readonly anomaly = input.required<ReconciliationAnomalyRead>();

  readonly parsed = computed<AnomalyParsedDetails>(() =>
    parseAnomalyForDisplay(this.anomaly())
  );

  readonly canReviewEvidence = computed(() =>
    this.businessState.hasPermission('review_payment_evidence')
  );

  readonly hasEvidenceReviewLink = computed(() => {
    const p = this.parsed();
    return Boolean(p.paymentId && p.evidenceId && this.canReviewEvidence());
  });
}
