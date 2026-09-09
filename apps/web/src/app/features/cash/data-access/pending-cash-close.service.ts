import { Injectable } from '@angular/core';

export interface PendingCashClose {
  readonly shiftId: string;
  readonly observedCash: string;
  readonly currency: string;
  readonly idempotencyKey: string;
}

@Injectable({
  providedIn: 'root',
})
export class PendingCashCloseService {
  private readonly STORAGE_KEY = 'recon_pending_cash_close';

  /**
   * Persists pending close command into sessionStorage BEFORE issuing POST to backend.
   */
  savePending(pending: PendingCashClose): void {
    try {
      sessionStorage.setItem(this.STORAGE_KEY, JSON.stringify(pending));
    } catch {
      // Storage unavailable or disabled
    }
  }

  /**
   * Retrieves pending close command strictly if it matches the specified shiftId (CASE B).
   * If it belongs to a different shift, returns null (CASE D).
   */
  getPending(shiftId: string): PendingCashClose | null {
    try {
      const raw = sessionStorage.getItem(this.STORAGE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<PendingCashClose>;
      if (
        parsed &&
        typeof parsed.shiftId === 'string' &&
        parsed.shiftId === shiftId &&
        typeof parsed.observedCash === 'string' &&
        typeof parsed.currency === 'string' &&
        typeof parsed.idempotencyKey === 'string'
      ) {
        return {
          shiftId: parsed.shiftId,
          observedCash: parsed.observedCash,
          currency: parsed.currency,
          idempotencyKey: parsed.idempotencyKey,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Clears pending close session state upon verified close success (CASE A / SUCCESS).
   * If shiftId is provided, only removes if it matches that shiftId.
   */
  clearPending(shiftId?: string): void {
    try {
      if (!shiftId) {
        sessionStorage.removeItem(this.STORAGE_KEY);
        return;
      }
      const existing = this.getPending(shiftId);
      if (existing) {
        sessionStorage.removeItem(this.STORAGE_KEY);
      }
    } catch {
      // Storage unavailable or disabled
    }
  }
}
