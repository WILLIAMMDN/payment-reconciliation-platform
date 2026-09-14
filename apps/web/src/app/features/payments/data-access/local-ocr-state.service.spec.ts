import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { LocalOcrSuggestion } from '../domain/local-ocr';
import { LocalOcrStateService, LocalOcrTimings } from './local-ocr-state.service';

const suggestion: LocalOcrSuggestion = {
  payment_method: { value: 'YAPE', confidence: 97 },
  amount: { value: '9.92', confidence: 96 },
  currency: { value: 'PEN', confidence: 96 },
  operation_code: { value: '26101992', confidence: 94 },
  recipient: null,
  occurred_at: null,
  overallConfidence: 96,
  hasCriticalGaps: true,
};

const timings: LocalOcrTimings = {
  decodeMs: 4,
  preprocessMs: 8,
  workerInitMs: 100,
  ocrMs: 250,
  parseMs: 1,
  totalMs: 363,
  warmWorker: false,
};

describe('LocalOcrStateService', () => {
  it('keeps advisory data in memory and associates it with finalized evidence', () => {
    const service = TestBed.inject(LocalOcrStateService);
    const runId = service.begin('payment-1');

    service.publish('payment-1', runId, suggestion, timings);
    service.attachEvidence('payment-1', 'evidence-1');

    expect(service.getForPayment('payment-1')?.status).toBe('suggestion');
    expect(service.getForEvidence('payment-1', 'evidence-1')?.suggestion).toEqual(suggestion);
    expect(service.getForEvidence('payment-1', 'other-evidence')).toBeNull();
  });

  it('ignores a stale OCR completion after a newer capture starts', () => {
    const service = TestBed.inject(LocalOcrStateService);
    const staleRun = service.begin('payment-2');
    const currentRun = service.begin('payment-2');

    service.publish('payment-2', staleRun, suggestion, timings);
    expect(service.getForPayment('payment-2')?.status).toBe('analyzing');

    service.publish('payment-2', currentRun, suggestion, { ...timings, warmWorker: true });
    expect(service.getForPayment('payment-2')?.timings?.warmWorker).toBe(true);
  });

  it('discards session data explicitly without durable storage', () => {
    const service = TestBed.inject(LocalOcrStateService);
    service.begin('payment-3');
    service.clearPayment('payment-3');
    expect(service.getForPayment('payment-3')).toBeNull();
  });

  it('records failureReason when markUnavailable is called', () => {
    const service = TestBed.inject(LocalOcrStateService);
    const runId = service.begin('payment-4');
    service.markUnavailable('payment-4', runId, timings, 'image_decode_failed');
    const session = service.getForPayment('payment-4');
    expect(session?.status).toBe('unavailable');
    expect(session?.failureReason).toBe('image_decode_failed');
  });
});
