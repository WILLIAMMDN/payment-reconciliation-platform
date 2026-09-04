import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';

import { CashRepository } from '../../data-access/cash.repository';
import { CashCloseSummaryComponent } from '../../ui/cash-close-summary/cash-close-summary.component';
import { MoneyDisplayComponent } from '../../../../shared/ui/money-display/money-display.component';
import { CashDifferenceBadgeComponent } from '../../../../shared/ui/cash-difference-badge/cash-difference-badge.component';
import {
  calculateCashDifference,
  fromMinorUnits,
  toMinorUnits,
} from '../../../../shared/domain/money';

@Component({
  selector: 'app-cash-close-page',
  standalone: true,
  imports: [
    RouterLink,
    FormsModule,
    DecimalPipe,
    NzIconDirective,
    CashCloseSummaryComponent,
    MoneyDisplayComponent,
    CashDifferenceBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-close-page.component.html',
  styleUrl: './cash-close-page.component.css',
})
export class CashClosePageComponent {
  private readonly cashRepo = inject(CashRepository);
  private readonly router = inject(Router);
  private readonly message = inject(NzMessageService);

  readonly position = this.cashRepo.getCashPosition();
  readonly activeClose = this.cashRepo.getActiveClose();

  // User input for physical counted cash
  readonly countedInput = signal<string>('');
  readonly notesInput = signal<string>('');
  readonly cashierName = signal<string>('Cajero Principal');
  readonly isSubmitting = signal<boolean>(false);

  // Parse counted input safely to integer minor units
  readonly parsedCountedMinor = computed(() => {
    const inputVal = this.countedInput().trim();
    if (!inputVal) return 0;
    return toMinorUnits(inputVal);
  });

  // Calculate live difference: counted - expected
  readonly liveDifference = computed(() => {
    const expected = this.position().expectedCashMinor;
    const counted = this.parsedCountedMinor();
    return calculateCashDifference(counted, expected);
  });

  readonly isInputEntered = computed(() => this.countedInput().trim().length > 0);

  setCountedToExpected(): void {
    const expected = this.position().expectedCashMinor;
    this.countedInput.set(fromMinorUnits(expected).toFixed(2));
  }

  setDemoDeficit(): void {
    const expected = this.position().expectedCashMinor;
    const deficit = Math.max(0, expected - 1000); // S/ 10.00 less
    this.countedInput.set(fromMinorUnits(deficit).toFixed(2));
  }

  setDemoSurplus(): void {
    const expected = this.position().expectedCashMinor;
    const surplus = expected + 1500; // S/ 15.00 more
    this.countedInput.set(fromMinorUnits(surplus).toFixed(2));
  }

  async confirmCashClose(): Promise<void> {
    if (!this.isInputEntered() || this.isSubmitting()) return;

    this.isSubmitting.set(true);
    try {
      await this.cashRepo.performCashClose({
        countedCashMinor: this.parsedCountedMinor(),
        notes: this.notesInput().trim() || undefined,
        cashierName: this.cashierName(),
      });

      this.message.success('Cierre de caja completado satisfactoriamente.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al efectuar el cierre';
      this.message.error(msg);
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
