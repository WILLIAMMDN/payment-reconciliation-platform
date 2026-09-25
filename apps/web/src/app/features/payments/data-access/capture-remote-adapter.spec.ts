import { describe, expect, it } from 'vitest';

import { normalizeOccurredAtForApi } from './capture-remote-adapter';

describe('normalizeOccurredAtForApi', () => {
  it('converts the naive datetime emitted by receipt OCR into an aware ISO timestamp', () => {
    const result = normalizeOccurredAtForApi(
      '2026-09-14 15:30',
      '2026-09-25T16:00:00.000Z'
    );

    expect(Number.isNaN(Date.parse(result))).toBe(false);
    expect(result).toMatch(/Z$/);
  });

  it('supports OCR timestamps with Spanish-style am/pm text', () => {
    const result = normalizeOccurredAtForApi(
      '2026-09-14 11:42 am',
      '2026-09-25T16:00:00.000Z'
    );

    expect(Number.isNaN(Date.parse(result))).toBe(false);
    expect(result).toMatch(/Z$/);
  });

  it('normalizes an already aware timestamp without changing the instant', () => {
    expect(
      normalizeOccurredAtForApi(
        '2026-09-14T15:30:00-05:00',
        '2026-09-25T16:00:00.000Z'
      )
    ).toBe('2026-09-14T20:30:00.000Z');
  });

  it('uses the durable capture instant for date-only OCR instead of inventing midnight', () => {
    expect(
      normalizeOccurredAtForApi(
        '2026-09-14',
        '2026-09-14T16:47:00.000Z'
      )
    ).toBe('2026-09-14T16:47:00.000Z');
  });

  it('uses the supplied fallback when OCR returns an invalid timestamp', () => {
    expect(
      normalizeOccurredAtForApi(
        'fecha ilegible',
        '2026-09-25T16:00:00.000Z'
      )
    ).toBe('2026-09-25T16:00:00.000Z');
  });
});
