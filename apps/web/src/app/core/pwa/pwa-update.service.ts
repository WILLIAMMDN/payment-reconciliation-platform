import { Injectable, computed, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { TransactionTrackerService } from '../transaction/transaction-tracker.service';

@Injectable({
  providedIn: 'root',
})
export class PwaUpdateService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly transactionTracker = inject(TransactionTrackerService);

  private readonly _updateAvailable = signal<boolean>(false);
  readonly updateAvailable = this._updateAvailable.asReadonly();

  readonly canSafelyReload = computed(() => !this.transactionTracker.hasActiveOperation());

  constructor() {
    if (this.swUpdate && this.swUpdate.isEnabled) {
      this.swUpdate.versionUpdates
        .pipe(filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'))
        .subscribe(() => {
          this._updateAvailable.set(true);
        });
    }
  }

  /**
   * Allows setting update available state programmatically (e.g. for testing).
   */
  setMockUpdateAvailable(available: boolean): void {
    this._updateAvailable.set(available);
  }

  /**
   * Activates the downloaded update and reloads the window safely,
   * strictly refusing to reload if a financial transaction is actively executing.
   *
   * @param reloadFn Optional custom reload callback (defaults to window.location.reload).
   * @returns true if update was applied, false if blocked by active transaction.
   */
  async applyUpdate(reloadFn: () => void = () => window.location.reload()): Promise<boolean> {
    if (!this.canSafelyReload()) {
      return false;
    }

    if (this.swUpdate && this.swUpdate.isEnabled) {
      try {
        await this.swUpdate.activateUpdate();
      } catch (err: unknown) {
        console.error('Error activating service worker update:', err);
      }
    }

    this._updateAvailable.set(false);
    reloadFn();
    return true;
  }
}
