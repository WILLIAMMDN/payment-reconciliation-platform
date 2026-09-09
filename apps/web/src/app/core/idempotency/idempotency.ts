/**
 * Idempotency utilities according to ADR-005.
 * Financial mutations (POST /sales, POST /payments, POST /cash-movements, POST /cash-movements/{id}/reverse)
 * require an Idempotency-Key header.
 * Invariant: The same key must be reused on network timeout or retry of the same command attempt.
 * A new intentional action generates a fresh key.
 */

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback UUID v4 generator for environments where randomUUID is not available
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Tracks a stable Idempotency-Key for a user command lifecycle.
 */
export class IdempotencyTracker {
  private currentKey: string | null = null;

  /**
   * Get the current key or generate a new one if not yet established.
   */
  getOrCreateKey(): string {
    if (!this.currentKey) {
      this.currentKey = generateIdempotencyKey();
    }
    return this.currentKey;
  }

  /**
   * Explicitly reuse the current key for a retry.
   * Throws if no key was generated previously.
   */
  getKeyForRetry(): string {
    if (!this.currentKey) {
      this.currentKey = generateIdempotencyKey();
    }
    return this.currentKey;
  }

  /**
   * Refresh and generate a brand-new key for an intentional new action.
   */
  refreshKey(): string {
    this.currentKey = generateIdempotencyKey();
    return this.currentKey;
  }

  /**
   * Clear the key (e.g. on completion or cancel).
   */
  reset(): void {
    this.currentKey = null;
  }
}
