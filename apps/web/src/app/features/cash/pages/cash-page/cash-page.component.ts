import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe, SlicePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTagComponent } from 'ng-zorro-antd/tag';
import { NzMessageService } from 'ng-zorro-antd/message';

import { CashRepository } from '../../data-access/cash.repository';
import { CashMovement } from '../../domain/cash.model';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { CashDifferenceBadgeComponent } from '../../../../shared/ui/cash-difference-badge/cash-difference-badge.component';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { InMemorySessionStore } from '../../../../core/session/in-memory-session.store';
import { APP_CONFIG } from '../../../../core/config/app-config.token';
import { IdempotencyTracker } from '../../../../core/idempotency/idempotency';
import {
  formatBigIntToExactMoney,
  normalizeMoneyInput,
  parseExactMoneyToBigInt,
} from '../../../../shared/domain/money';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { ConnectivityService } from '../../../../core/connectivity/connectivity.service';
import { TransactionTrackerService } from '../../../../core/transaction/transaction-tracker.service';

@Component({
  selector: 'app-cash-page',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    SlicePipe,
    FormsModule,
    NzIconDirective,
    NzTableModule,
    NzTagComponent,
    MoneyDisplayComponent,
    CashDifferenceBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-page.component.html',
  styleUrl: './cash-page.component.css',
})
export class CashPageComponent {
  private readonly cashRepo = inject(CashRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly store = inject(InMemorySessionStore);
  private readonly message = inject(NzMessageService);
  private readonly config = inject(APP_CONFIG);
  private readonly connectivity = inject(ConnectivityService);
  private readonly transactionTracker = inject(TransactionTrackerService);

  readonly isOnline = this.connectivity.isOnline;

  readonly position = this.cashRepo.getCashPosition();
  readonly movements = this.cashRepo.getCashMovements();
  readonly activeClose = this.cashRepo.getActiveClose();

  readonly isShiftOpen = this.shiftContext.isShiftOpen;
  readonly currentShift = this.shiftContext.currentShift;

  // Digital metrics
  readonly digitalTotals = this.store.digitalTotals;
  readonly totalDigitalMinor = this.store.totalDigitalMinor;

  // Net outflows computed from backend position components
  readonly netOutflows = computed(() => {
    const pos = this.position();
    if (!pos) return '0.00';
    try {
      const payoutBig = parseExactMoneyToBigInt(pos.payout) - parseExactMoneyToBigInt(pos.reversals.payout);
      const dropBig = parseExactMoneyToBigInt(pos.cash_drop) - parseExactMoneyToBigInt(pos.reversals.cash_drop);
      return formatBigIntToExactMoney(payoutBig + dropBig);
    } catch {
      return '0.00';
    }
  });

  // Authorization: WORKER cannot reverse movements; OWNER/ADMIN can
  readonly canReverse = computed(() => this.config.devContext.role !== 'WORKER');

  // Movement form state
  readonly showMovementForm = signal<boolean>(false);
  readonly movementType = signal<'CASH_IN' | 'PAYOUT' | 'CASH_DROP'>('CASH_IN');
  readonly movementAmount = signal<string>('50.00');
  readonly movementReason = signal<string>('');
  readonly isSubmittingMovement = signal<boolean>(false);
  readonly movementError = signal<string | null>(null);
  private readonly movementTracker = new IdempotencyTracker();

  // Reversal form state
  readonly showReversalForm = signal<boolean>(false);
  readonly targetMovement = signal<CashMovement | null>(null);
  readonly reversalReason = signal<string>('');
  readonly isSubmittingReversal = signal<boolean>(false);
  readonly reversalError = signal<string | null>(null);
  private readonly reversalTracker = new IdempotencyTracker();

  readonly normalizedMovementAmount = computed(() => normalizeMoneyInput(this.movementAmount()));
  readonly isValidMovementAmount = computed(() => {
    const norm = this.normalizedMovementAmount();
    if (!norm) return false;
    try {
      return parseExactMoneyToBigInt(norm) > 0n;
    } catch {
      return false;
    }
  });

  constructor() {
    this.shiftContext.loadCurrentShift().subscribe((shift) => {
      if (shift) {
        if (shift.status === 'OPEN') {
          this.cashRepo.loadCashPosition(shift.id).subscribe();
        } else if (shift.status === 'CLOSED') {
          this.cashRepo.loadCashClose(shift.id).subscribe();
        }
      }
    });
  }

  openMovementForm(): void {
    if (!this.isShiftOpen()) {
      this.message.warning('Debes abrir caja primero antes de registrar un movimiento.');
      return;
    }
    this.movementTracker.refreshKey();
    this.movementError.set(null);
    this.movementReason.set('');
    this.showMovementForm.set(true);
  }

  closeMovementForm(): void {
    this.showMovementForm.set(false);
    this.movementError.set(null);
  }

  async submitMovement(isRetry: boolean = false): Promise<void> {
    if (!this.isShiftOpen() || !this.isValidMovementAmount() || !this.movementReason().trim()) {
      return;
    }

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para registrar movimientos de caja necesitas volver a estar en línea.');
      return;
    }

    if (this.isSubmittingMovement()) return;

    const endOp = this.transactionTracker.startOperation();
    this.isSubmittingMovement.set(true);
    this.movementError.set(null);

    const key = isRetry ? this.movementTracker.getKeyForRetry() : this.movementTracker.getOrCreateKey();
    const amountStr = this.normalizedMovementAmount() || '0.00';

    try {
      await this.cashRepo.createMovement(
        this.movementType(),
        amountStr,
        this.movementReason().trim(),
        key
      );

      this.message.success('Movimiento de caja registrado exitosamente');
      this.showMovementForm.set(false);
      this.movementReason.set('');
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Error al registrar el movimiento de caja');
      this.movementError.set(msg);
      this.message.error(msg);
    } finally {
      this.isSubmittingMovement.set(false);
      endOp();
    }
  }

  openReversalForm(mov: CashMovement): void {
    if (!this.canReverse()) {
      this.message.warning('Tu rol no tiene permisos para revertir movimientos.');
      return;
    }
    this.reversalTracker.refreshKey();
    this.targetMovement.set(mov);
    this.reversalReason.set('');
    this.reversalError.set(null);
    this.showReversalForm.set(true);
  }

  closeReversalForm(): void {
    this.showReversalForm.set(false);
    this.targetMovement.set(null);
    this.reversalError.set(null);
  }

  async submitReversal(isRetry: boolean = false): Promise<void> {
    const target = this.targetMovement();
    if (!target || !this.reversalReason().trim()) return;

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para revertir movimientos necesitas volver a estar en línea.');
      return;
    }

    if (this.isSubmittingReversal()) return;

    const endOp = this.transactionTracker.startOperation();
    this.isSubmittingReversal.set(true);
    this.reversalError.set(null);

    const key = isRetry ? this.reversalTracker.getKeyForRetry() : this.reversalTracker.getOrCreateKey();

    try {
      await this.cashRepo.reverseMovement(
        target.id,
        this.reversalReason().trim(),
        key
      );

      this.message.success('Reversión de movimiento registrada exitosamente');
      this.closeReversalForm();
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Error al registrar la reversión');
      this.reversalError.set(msg);
      this.message.error(msg);
    } finally {
      this.isSubmittingReversal.set(false);
      endOp();
    }
  }

  isMovementReversible(mov: CashMovement): boolean {
    if (!this.isShiftOpen() || !this.canReverse()) return false;
    if (mov.type === 'REVERSAL' || mov.type === 'INITIAL' || mov.type === 'SALE') return false;

    // Check if already reversed by another movement in the list
    const hasBeenReversed = this.movements().some(
      (m) => m.type === 'REVERSAL' && m.reverses_cash_movement_id === mov.id
    );

    return !hasBeenReversed;
  }
}
