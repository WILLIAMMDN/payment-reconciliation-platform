import { Injectable, computed, signal } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class TransactionTrackerService {
  private readonly _activeOperations = signal<number>(0);

  readonly activeOperations = this._activeOperations.asReadonly();
  readonly hasActiveOperation = computed(() => this._activeOperations() > 0);

  /**
   * Begins an active operation and returns a release callback
   * that MUST be invoked when the operation completes (success or failure).
   */
  startOperation(): () => void {
    this._activeOperations.update((count) => count + 1);
    let completed = false;

    return () => {
      if (!completed) {
        completed = true;
        this._activeOperations.update((count) => Math.max(0, count - 1));
      }
    };
  }

  /**
   * Reset active operations count (primarily for test tear-down).
   */
  reset(): void {
    this._activeOperations.set(0);
  }
}
