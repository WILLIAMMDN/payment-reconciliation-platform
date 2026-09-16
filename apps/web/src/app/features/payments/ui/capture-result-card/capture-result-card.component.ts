import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  computed,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { ActiveCaptureSession } from '../../data-access/capture-orchestrator.service';
import { PaymentMethod } from '../../data-access/payments-http.models';
import {
  formatExactMoneyDisplay,
  isValidMoneyString,
  normalizeMoneyInput,
  parseExactMoneyToBigInt,
} from '../../../../shared/domain/money';

@Component({
  selector: 'app-capture-result-card',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './capture-result-card.component.html',
  styleUrl: './capture-result-card.component.css',
})
export class CaptureResultCardComponent implements OnInit, OnChanges {
  readonly sessionSignal = signal<ActiveCaptureSession | null>(null);
  readonly isOnlineSignal = signal<boolean>(true);
  readonly isSyncingSignal = signal<boolean>(false);

  @Input({ required: true })
  set session(val: ActiveCaptureSession) {
    this._session = val;
    this.sessionSignal.set(val);
    this.syncFormFromSession(val);
  }
  get session(): ActiveCaptureSession {
    return this._session;
  }
  private _session!: ActiveCaptureSession;

  @Input()
  set isOnline(val: boolean) {
    this._isOnline = val;
    this.isOnlineSignal.set(val);
  }
  get isOnline(): boolean {
    return this._isOnline;
  }
  private _isOnline: boolean = true;

  @Input()
  set isSyncing(val: boolean) {
    this._isSyncing = val;
    this.isSyncingSignal.set(val);
  }
  get isSyncing(): boolean {
    return this._isSyncing;
  }
  private _isSyncing: boolean = false;

  @Output() readonly captureAnother = new EventEmitter<void>();
  @Output() readonly finish = new EventEmitter<void>();
  @Output() readonly updateData = new EventEmitter<{
    readonly amount?: string;
    readonly method?: PaymentMethod;
    readonly operationCode?: string;
    readonly recipient?: string;
  }>();
  @Output() readonly confirm = new EventEmitter<{
    readonly amount: string;
    readonly method: PaymentMethod;
    readonly operationCode?: string;
    readonly recipient?: string;
  }>();
  @Output() readonly retrySync = new EventEmitter<void>();

  readonly isEditing = signal<boolean>(false);
  readonly editAmount = signal<string>('');
  readonly editMethod = signal<PaymentMethod | ''>('');
  readonly editOperationCode = signal<string>('');
  readonly editRecipient = signal<string>('');

  // Explicit user manual-edit tracking so late OCR results never overwrite human intent
  readonly amountManuallyEdited = signal<boolean>(false);
  readonly methodManuallyEdited = signal<boolean>(false);
  readonly operationCodeManuallyEdited = signal<boolean>(false);
  readonly recipientManuallyEdited = signal<boolean>(false);

  readonly isSynced = computed(() => this.sessionSignal()?.stage === 'SYNCED');
  readonly isConfirmed = computed(() => Boolean(this.sessionSignal()?.operatorConfirmed));
  readonly isReadingOcr = computed(() => this.sessionSignal()?.ocrStatus === 'reading');

  readonly hasSyncError = computed(
    () =>
      (this.sessionSignal()?.stage === 'FAILED' || Boolean(this.sessionSignal()?.error)) &&
      this.sessionSignal()?.stage !== 'SYNCED'
  );

  readonly effectiveAmount = computed(() => {
    const raw = this.isEditing()
      ? this.editAmount()
      : (this.sessionSignal()?.amount ?? this.editAmount());
    return normalizeMoneyInput(raw) || null;
  });

  readonly effectiveMethod = computed<PaymentMethod | null>(() => {
    const raw = this.isEditing()
      ? this.editMethod()
      : (this.sessionSignal()?.method ?? this.editMethod());
    if (raw === 'YAPE' || raw === 'PLIN' || raw === 'BANK_TRANSFER') {
      return raw;
    }
    return null;
  });

  readonly canConfirm = computed(() => {
    if (this.isSynced() || this.isConfirmed()) {
      return false;
    }
    const amt = this.effectiveAmount();
    const meth = this.effectiveMethod();
    if (!meth) {
      return false;
    }
    if (!amt || !isValidMoneyString(amt)) {
      return false;
    }
    return parseExactMoneyToBigInt(amt) > 0n;
  });

  readonly formattedAmount = computed(() => {
    const s = this.sessionSignal();
    const amt = s?.amount ?? this.effectiveAmount();
    return amt ? formatExactMoneyDisplay(amt, s?.currency || 'PEN') : 'Sin monto detectado';
  });

  readonly missingFinancialData = computed(
    () => !this.sessionSignal()?.amount || !this.sessionSignal()?.method
  );

  readonly needsReview = computed(
    () =>
      !this.isSynced() &&
      !this.isConfirmed() &&
      (this.sessionSignal()?.ocrStatus === 'review' ||
        this.sessionSignal()?.ocrStatus === 'unreadable' ||
        this.missingFinancialData())
  );

  readonly canEdit = computed(() => !this.isSynced() && !this.isConfirmed());

  readonly statusBannerType = computed<
    'synced' | 'error' | 'analyzing' | 'review' | 'offline' | 'syncing'
  >(() => {
    if (this.isSynced()) {
      return 'synced';
    }
    if (this.hasSyncError()) {
      return 'error';
    }
    if (!this.isConfirmed()) {
      if (this.isReadingOcr()) {
        return 'analyzing';
      }
      return 'review';
    }
    // Confirmed but not synced:
    if (!this.isOnlineSignal()) {
      return 'offline';
    }
    return 'syncing';
  });

  ngOnInit(): void {
    this.syncFormFromSession(this.session);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['session'] && this.session) {
      this.syncFormFromSession(this.session);
    }
  }

  private syncFormFromSession(session: ActiveCaptureSession | undefined): void {
    if (!session) return;

    if (!this.amountManuallyEdited() && session.amount !== undefined) {
      this.editAmount.set(session.amount || '');
    }
    if (!this.methodManuallyEdited() && session.method !== undefined) {
      this.editMethod.set(session.method || '');
    }
    if (!this.operationCodeManuallyEdited() && session.operationCode !== undefined) {
      this.editOperationCode.set(session.operationCode || '');
    }
    if (!this.recipientManuallyEdited() && session.recipient !== undefined) {
      this.editRecipient.set(session.recipient || '');
    }
  }

  onAmountChange(val: string): void {
    this.amountManuallyEdited.set(true);
    this.editAmount.set(val);
  }

  onMethodChange(val: string): void {
    this.methodManuallyEdited.set(true);
    if (val === 'YAPE' || val === 'PLIN' || val === 'BANK_TRANSFER') {
      this.editMethod.set(val);
    } else {
      this.editMethod.set('');
    }
  }

  onOperationCodeChange(val: string): void {
    this.operationCodeManuallyEdited.set(true);
    this.editOperationCode.set(val);
  }

  onRecipientChange(val: string): void {
    this.recipientManuallyEdited.set(true);
    this.editRecipient.set(val);
  }

  toggleEdit(): void {
    if (!this.canEdit()) return;
    this.isEditing.update((val) => !val);
  }

  saveCorrections(): void {
    if (!this.canEdit()) return;
    const norm = normalizeMoneyInput(this.editAmount()) || undefined;
    const meth = this.editMethod();
    this.updateData.emit({
      amount: norm,
      method: meth ? meth : undefined,
      operationCode: this.editOperationCode().trim() || undefined,
      recipient: this.editRecipient().trim() || undefined,
    });
    this.isEditing.set(false);
  }

  confirmCapture(): void {
    if (!this.canConfirm() || this.isSynced() || this.isConfirmed()) {
      return;
    }
    const amount = this.effectiveAmount();
    const method = this.effectiveMethod();
    if (!amount || !method) {
      return;
    }

    const opCode = this.isEditing()
      ? this.editOperationCode().trim()
      : (this.session?.operationCode || this.editOperationCode()).trim();
    const recipient = this.isEditing()
      ? this.editRecipient().trim()
      : (this.session?.recipient || this.editRecipient()).trim();

    this.confirm.emit({
      amount,
      method,
      operationCode: opCode || undefined,
      recipient: recipient || undefined,
    });
    this.isEditing.set(false);
  }
}
