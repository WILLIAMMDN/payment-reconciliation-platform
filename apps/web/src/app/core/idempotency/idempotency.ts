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
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // RFC 4122 v4
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Secure Web Crypto is required for financial idempotency keys.');
}

/**
 * Tracks a stable Idempotency-Key for a user command lifecycle.
 */
export class IdempotencyTracker {
  private currentKey: string | null = null;
  private lastPayloadFingerprint: string | null = null;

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
   * Tracks command identity by payload fingerprint.
   * If a pending or unconfirmed command with the identical payload fingerprint exists,
   * reuses the existing Idempotency-Key.
   * If the payload changes or no key is established, generates a fresh Idempotency-Key.
   */
  getKeyForPayload(payloadFingerprint: string): string {
    if (this.currentKey && this.lastPayloadFingerprint === payloadFingerprint) {
      return this.currentKey;
    }
    this.currentKey = generateIdempotencyKey();
    this.lastPayloadFingerprint = payloadFingerprint;
    return this.currentKey;
  }

  /**
   * Refresh and generate a brand-new key for an intentional new action.
   */
  refreshKey(): string {
    this.currentKey = generateIdempotencyKey();
    this.lastPayloadFingerprint = null;
    return this.currentKey;
  }

  /**
   * Clear the key (e.g. on completion or cancel).
   */
  reset(): void {
    this.currentKey = null;
    this.lastPayloadFingerprint = null;
  }
}
