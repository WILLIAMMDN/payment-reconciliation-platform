import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzMessageService } from 'ng-zorro-antd/message';

import { CashRepository } from '../../data-access/cash.repository';
import { CashMovement } from '../../domain/cash.model';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { CashDifferenceBadgeComponent } from '../../../../shared/ui/cash-difference-badge/cash-difference-badge.component';
import { StatusTagComponent } from '../../../../shared/ui/status-tag/status-tag.component';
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

import { BusinessContextService } from '../../../../core/business/business-context.service';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-cash-page',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    FormsModule,
    NzIconDirective,
    NzTableModule,
    MoneyDisplayComponent,
    CashDifferenceBadgeComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-page.component.html',
  styleUrl: './cash-page.component.css',
})
export class CashPageComponent {
  private readonly cashRepo = inject(CashRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly businessContext = inject(BusinessContextService);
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

  readonly canProvision = computed(() => {
    if (this.businessContext.activeBusiness()) {
      return (
        this.businessContext.hasPermission('create_branch') &&
        this.businessContext.hasPermission('create_register')
      );
    }
    return this.config.devContext.role !== 'WORKER';
  });
  readonly noRegisterAssigned = this.shiftContext.noRegisterAssigned;

  // Authorization from backend permissions with devContext fallback
  readonly canReverse = computed(() => {
    if (this.businessContext.activeBusiness()) {
      return this.businessContext.hasPermission('reverse_cash_movement');
    }
    return this.config.devContext.role !== 'WORKER';
  });
  readonly canOpenShift = computed(() => {
    if (this.shiftContext.noRegisterAssigned()) {
      return false;
    }
    if (this.businessContext.activeBusiness()) {
      return this.businessContext.hasPermission('open_shift');
    }
    return this.config.devContext.role !== 'WORKER';
  });

  // Provisioning state
  readonly isProvisioning = signal<boolean>(false);

  // Open shift modal state
  readonly showOpenShiftModal = signal<boolean>(false);
  readonly openingCashInput = signal<string>('');
  readonly isOpeningShift = signal<boolean>(false);
  readonly openShiftError = signal<string | null>(null);
  readonly normalizedOpeningCash = computed(() => normalizeMoneyInput(this.openingCashInput()));
  readonly isValidOpeningCash = computed(() => {
    const raw = this.openingCashInput().trim();
    if (!raw) return false;
    const norm = this.normalizedOpeningCash();
    if (norm === null || norm === '') return false;
    try {
      return parseExactMoneyToBigInt(norm) >= 0n;
    } catch {
      return false;
    }
  });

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
    const businessId =
      this.businessContext.activeBusinessId() ?? this.config.devContext.defaultBusinessId;
    if (!businessId) {
      return;
    }

    this.shiftContext.initShiftForBusiness(businessId, this.canProvision()).subscribe((shift) => {
      if (shift?.status === 'OPEN') {
        // Reuse the resident drawer position while it is fresh. Navigation
        // back to Caja must not re-fetch a value already on screen.
        void this.cashRepo.ensureCashPosition().settled;
      } else if (shift?.status === 'CLOSED') {
        this.cashRepo.loadCashClose(shift.id).subscribe();
      }
    });
  }

  provisionBranchAndRegister(): void {
    if (!this.canProvision() || this.isProvisioning()) return;
    const businessId =
      this.businessContext.activeBusinessId() ?? this.config.devContext.defaultBusinessId;
    if (!businessId) return;
    this.isProvisioning.set(true);
    this.shiftContext.refreshShiftForBusiness(businessId, true).subscribe({
      next: (shift) => {
        this.isProvisioning.set(false);
        if (shift && shift.status === 'OPEN') {
          void this.cashRepo.ensureCashPosition().settled;
        }
        this.message.success('Sede y caja operativa inicializadas.');
      },
      error: (err: unknown) => {
        this.isProvisioning.set(false);
        const msg = getApiErrorMessage(err, 'Error al configurar la sede y caja.');
        this.message.error(msg);
      },
    });
  }

  openShiftDialog(): void {
    if (this.shiftContext.noRegisterAssigned() || !this.shiftContext.activeRegisterId()) {
      this.message.warning('No hay una caja asignada o configurada para este negocio.');
      return;
    }
    if (!this.canOpenShift()) {
      this.message.warning('Tu rol no tiene permisos para abrir turno.');
      return;
    }
    this.openingCashInput.set('');
    this.openShiftError.set(null);
    this.showOpenShiftModal.set(true);
  }

  closeShiftDialog(): void {
    this.showOpenShiftModal.set(false);
    this.openShiftError.set(null);
  }

  async confirmOpenShift(): Promise<void> {
    if (!this.isValidOpeningCash() || this.isOpeningShift()) return;

    if (!this.connectivity.isOnline()) {
      this.message.warning('Sin conexión. Para abrir turno necesitas estar en línea.');
      return;
    }

    const norm = this.normalizedOpeningCash() || '0.00';
    this.isOpeningShift.set(true);
    this.openShiftError.set(null);

    try {
      const shift = await firstValueFrom(this.shiftContext.openShift(norm));
      this.message.success('Turno de caja abierto exitosamente');
      this.showOpenShiftModal.set(false);
      if (shift) {
        // A newly opened shift is a new cache scope: this always fetches, and
        // stamps the position so the next visit to Caja reuses it.
        void this.cashRepo.ensureCashPosition().settled;
      }
    } catch (err: unknown) {
      const msg = getApiErrorMessage(err, 'Error al abrir el turno de caja.');
      this.openShiftError.set(msg);
      this.message.error(msg);
    } finally {
      this.isOpeningShift.set(false);
    }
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
