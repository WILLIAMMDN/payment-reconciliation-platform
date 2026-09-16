import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { ActiveCaptureSession } from '../../data-access/capture-orchestrator.service';
import { PaymentMethod } from '../../data-access/payments-http.models';
import { formatExactMoneyDisplay, normalizeMoneyInput } from '../../../../shared/domain/money';

@Component({
  selector: 'app-capture-result-card',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './capture-result-card.component.html',
  styleUrl: './capture-result-card.component.css',
})
export class CaptureResultCardComponent implements OnInit {
  @Input({ required: true }) session!: ActiveCaptureSession;
  @Input() isOnline: boolean = true;
  @Input() isSyncing: boolean = false;

  @Output() readonly captureAnother = new EventEmitter<void>();
  @Output() readonly finish = new EventEmitter<void>();
  @Output() readonly updateData = new EventEmitter<{
    readonly amount?: string;
    readonly method?: PaymentMethod;
    readonly operationCode?: string;
    readonly recipient?: string;
  }>();

  readonly isEditing = signal<boolean>(false);
  readonly editAmount = signal<string>('');
  readonly editMethod = signal<PaymentMethod>('YAPE');
  readonly editOperationCode = signal<string>('');
  readonly editRecipient = signal<string>('');

  readonly formattedAmount = computed(() => {
    const amt = this.session?.amount;
    return amt ? formatExactMoneyDisplay(amt, this.session.currency) : 'Sin monto detectado';
  });

  readonly isSynced = computed(() => this.session?.stage === 'SYNCED');
  readonly hasSyncError = computed(
    () => this.session?.stage === 'FAILED' || Boolean(this.session?.error)
  );
  readonly missingFinancialData = computed(
    () => !this.session?.amount || !this.session?.method
  );
  readonly needsReview = computed(
    () =>
      this.session?.ocrStatus === 'review' ||
      this.session?.ocrStatus === 'unreadable' ||
      this.missingFinancialData()
  );

  ngOnInit(): void {
    if (this.session) {
      this.editAmount.set(this.session.amount || '');
      this.editMethod.set(this.session.method || 'YAPE');
      this.editOperationCode.set(this.session.operationCode || '');
      this.editRecipient.set(this.session.recipient || '');
    }
  }

  toggleEdit(): void {
    this.isEditing.update((val) => !val);
  }

  saveCorrections(): void {
    const norm = normalizeMoneyInput(this.editAmount()) || undefined;
    this.updateData.emit({
      amount: norm,
      method: this.editMethod(),
      operationCode: this.editOperationCode().trim() || undefined,
      recipient: this.editRecipient().trim() || undefined,
    });
    this.isEditing.set(false);
  }
}
