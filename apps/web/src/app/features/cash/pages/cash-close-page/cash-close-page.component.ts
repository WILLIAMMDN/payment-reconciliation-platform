import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { CashRepository } from '../../data-access/cash.repository';
import { CashCloseStatus } from '../../domain/cash.model';
import { CashCloseSummaryComponent } from '../../ui/cash-close-summary/cash-close-summary.component';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { CashDifferenceBadgeComponent } from '../../../../shared/ui/cash-difference-badge/cash-difference-badge.component';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { IdempotencyTracker } from '../../../../core/idempotency/idempotency';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import {
  formatBigIntToExactMoney,
  formatExactMoneyDisplay,
  normalizeMoneyInput,
  parseExactMoneyToBigInt,
} from '../../../../shared/domain/money';

export type LoadState = 'idle' | 'loading' | 'success' | 'error' | 'not-found';
export type MutationState = 'idle' | 'submitting' | 'success' | 'error';

@Component({
  selector: 'app-cash-close-page',
  standalone: true,
  imports: [
    RouterLink,
    FormsModule,
    NzIconDirective,
    CashCloseSummaryComponent,
    MoneyDisplayComponent,
    CashDifferenceBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-close-page.component.html',
  styleUrl: './cash-close-page.component.css',
})
export class CashClosePageComponent implements OnInit {
  private readonly cashRepo = inject(CashRepository);
  private readonly shiftContext = inject(ShiftContextService);
  private readonly router = inject(Router);
  private readonly message = inject(NzMessageService);

  readonly position = this.cashRepo.getCashPosition();
  readonly activeClose = this.cashRepo.getActiveClose();
  readonly currentShift = this.shiftContext.currentShift;
  readonly isShiftOpen = this.shiftContext.isShiftOpen;

  // Loading and mutation states
  readonly positionLoadState = signal<LoadState>('idle');
  readonly positionErrorMessage = signal<string | null>(null);
  readonly closeMutationState = signal<MutationState>('idle');
  readonly closeErrorMessage = signal<string | null>(null);
  readonly snapshotLoadState = signal<LoadState>('idle');

  // Form input signals
  readonly countedInput = signal<string>('');
  private readonly idempotencyTracker = new IdempotencyTracker();
  private pendingPayload: { observed_cash: string; currency: string; shift_id: string } | null = null;

  readonly normalizedCounted = computed(() => normalizeMoneyInput(this.countedInput()));

  readonly isValidCounted = computed(() => {
    const norm = this.normalizedCounted();
    if (!norm) return false;
    try {
      return parseExactMoneyToBigInt(norm) >= 0n;
    } catch {
      return false;
    }
  });

  readonly isInputEntered = computed(() => this.countedInput().trim().length > 0);

  // Live difference preview computed strictly with native bigint (UX only, not authoritative)
  readonly liveDifference = computed(() => {
    const norm = this.normalizedCounted();
    const pos = this.position();
    if (!norm || !pos) return null;
    try {
      const countedBig = parseExactMoneyToBigInt(norm);
      const expectedBig = parseExactMoneyToBigInt(pos.expected_cash);
      const diffBig = countedBig - expectedBig;
      const diffStr = formatBigIntToExactMoney(diffBig);
      const isBalanced = diffBig === 0n;
      const status: CashCloseStatus = isBalanced ? 'BALANCED' : 'DIFFERENCE';
      const absAmount = diffBig < 0n ? diffStr.slice(1) : diffStr;
      const formatted = formatExactMoneyDisplay(absAmount, pos.currency);
      const label = isBalanced
        ? 'Caja cuadrada'
        : diffBig < 0n
          ? `Faltante ${formatted}`
          : `Sobrante ${formatted}`;

      const variant: 'success' | 'danger' | 'warning' = isBalanced
        ? 'success'
        : diffBig < 0n
          ? 'danger'
          : 'warning';

      return {
        diffBig,
        diffStr,
        status,
        label,
        isBalanced,
        variant,
      };
    } catch {
      return null;
    }
  });

  ngOnInit(): void {
    this.initShiftAndPosition();
  }

  async initShiftAndPosition(): Promise<void> {
    // If shift is not loaded yet, fetch current shift
    if (!this.currentShift()) {
      await firstValueFrom(this.shiftContext.loadCurrentShift());
    }

    const shift = this.currentShift();
    if (!shift) {
      return;
    }

    if (shift.status === 'OPEN') {
      await this.loadPosition(shift.id);
    } else if (shift.status === 'CLOSED') {
      await this.loadSnapshot(shift.id);
    }
  }

  async loadPosition(shiftId: string): Promise<void> {
    this.positionLoadState.set('loading');
    this.positionErrorMessage.set(null);

    try {
      await firstValueFrom(this.cashRepo.loadCashPosition(shiftId));
      this.positionLoadState.set('success');
    } catch (err: unknown) {
      this.positionLoadState.set('error');
      const msg = getApiErrorMessage(err, 'Error al cargar la posición de caja.');
      this.positionErrorMessage.set(msg);
    }
  }

  async loadSnapshot(shiftId: string): Promise<void> {
    this.snapshotLoadState.set('loading');

    try {
      await firstValueFrom(this.cashRepo.loadCashClose(shiftId));
      this.snapshotLoadState.set('success');
    } catch {
      this.snapshotLoadState.set('error');
    }
  }

  setCountedToExpected(): void {
    const pos = this.position();
    if (pos) {
      this.countedInput.set(pos.expected_cash);
    }
  }

  setDemoDeficit(): void {
    const pos = this.position();
    if (pos) {
      try {
        const expBig = parseExactMoneyToBigInt(pos.expected_cash);
        const defBig = expBig > 500n ? expBig - 500n : 0n; // S/ 5.00 less
        this.countedInput.set(formatBigIntToExactMoney(defBig));
      } catch {
        this.countedInput.set('0.00');
      }
    }
  }

  setDemoSurplus(): void {
    const pos = this.position();
    if (pos) {
      try {
        const expBig = parseExactMoneyToBigInt(pos.expected_cash);
        const surBig = expBig + 500n; // S/ 5.00 more
        this.countedInput.set(formatBigIntToExactMoney(surBig));
      } catch {
        this.countedInput.set('0.00');
      }
    }
  }

  async confirmCashClose(isRetry: boolean = false): Promise<void> {
    if (this.closeMutationState() === 'submitting' || this.closeMutationState() === 'success') {
      return;
    }

    const shift = this.currentShift();
    if (!shift || shift.status !== 'OPEN') {
      this.message.warning('El turno de caja no está abierto.');
      return;
    }

    let observed: string;
    let currency: string;
    let shiftId: string;
    let key: string;

    if (isRetry && this.pendingPayload) {
      observed = this.pendingPayload.observed_cash;
      currency = this.pendingPayload.currency;
      shiftId = this.pendingPayload.shift_id;
      key = this.idempotencyTracker.getKeyForRetry();
    } else {
      const norm = this.normalizedCounted();
      if (!norm || !this.isValidCounted()) {
        this.message.warning('Ingresa un monto contado válido.');
        return;
      }
      observed = norm;
      currency = shift.currency;
      shiftId = shift.id;
      key = this.idempotencyTracker.refreshKey();
      this.pendingPayload = { observed_cash: observed, currency, shift_id: shiftId };
    }

    this.closeMutationState.set('submitting');
    this.closeErrorMessage.set(null);

    try {
      await this.cashRepo.closeShift(shiftId, observed, currency, key);
      this.closeMutationState.set('success');
      this.pendingPayload = null;
      this.message.success('Cierre de caja completado satisfactoriamente.');
    } catch (err: unknown) {
      this.closeMutationState.set('error');
      const msg = getApiErrorMessage(err, 'Error al efectuar el cierre de caja.');
      this.closeErrorMessage.set(msg);
      this.message.error(msg);
    }
  }
}
