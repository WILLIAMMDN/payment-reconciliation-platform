import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

export type NetworkStatus = 'online' | 'offline';

@Injectable({
  providedIn: 'root',
})
export class ConnectivityService {
  private readonly _isOnline = signal<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  readonly isOnline = this._isOnline.asReadonly();
  readonly status = computed<NetworkStatus>(() => (this._isOnline() ? 'online' : 'offline'));

  constructor() {
    if (typeof window !== 'undefined') {
      const handleOnline = () => this._isOnline.set(true);
      const handleOffline = () => this._isOnline.set(false);

      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);

      inject(DestroyRef).onDestroy(() => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      });
    }
  }

  /**
   * Override connectivity status programmatically for testing or manual simulation.
   */
  setMockOnline(online: boolean): void {
    this._isOnline.set(online);
  }
}
