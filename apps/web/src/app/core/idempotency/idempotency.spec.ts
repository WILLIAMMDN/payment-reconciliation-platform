import { describe, it, expect } from 'vitest';
import { generateIdempotencyKey, IdempotencyTracker } from './idempotency';

describe('Idempotency utilities (ADR-005)', () => {
  it('should generate valid UUID strings', () => {
    const key1 = generateIdempotencyKey();
    const key2 = generateIdempotencyKey();

    expect(key1).toBeTruthy();
    expect(key2).toBeTruthy();
    expect(key1).not.toBe(key2);
    expect(key1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it('should reuse the same key for retry in IdempotencyTracker', () => {
    const tracker = new IdempotencyTracker();
    const key = tracker.getOrCreateKey();

    expect(tracker.getKeyForRetry()).toBe(key);
    expect(tracker.getOrCreateKey()).toBe(key);
  });

  it('should generate a fresh key on refreshKey() for new action', () => {
    const tracker = new IdempotencyTracker();
    const key1 = tracker.getOrCreateKey();
    const key2 = tracker.refreshKey();

    expect(key2).not.toBe(key1);
    expect(tracker.getOrCreateKey()).toBe(key2);
  });

  it('should reset key on reset()', () => {
    const tracker = new IdempotencyTracker();
    const key1 = tracker.getOrCreateKey();
    tracker.reset();
    const key2 = tracker.getOrCreateKey();

    expect(key2).not.toBe(key1);
  });
});
