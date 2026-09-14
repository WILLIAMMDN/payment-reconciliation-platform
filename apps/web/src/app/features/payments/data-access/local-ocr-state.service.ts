import { Injectable, signal } from '@angular/core';

import { LocalOcrSuggestion } from '../domain/local-ocr';

export type LocalOcrStatus = 'analyzing' | 'suggestion' | 'unavailable';

export type LocalOcrFailureReason =
  | 'image_decode_failed'
  | 'worker_load_failed'
  | 'wasm_load_failed'
  | 'language_load_failed'
  | 'recognition_failed'
  | 'browser_unsupported';

export interface LocalOcrTimings {
  readonly decodeMs: number;
  readonly preprocessMs: number;
  readonly workerInitMs: number;
  readonly ocrMs: number;
  readonly parseMs: number;
  readonly totalMs: number;
  readonly warmWorker: boolean;
}

export interface LocalOcrSession {
  readonly runId: number;
  readonly paymentId: string;
  readonly evidenceId: string | null;
  readonly status: LocalOcrStatus;
  readonly failureReason?: LocalOcrFailureReason | null;
  readonly suggestion: LocalOcrSuggestion | null;
  readonly timings: LocalOcrTimings | null;
}

@Injectable({ providedIn: 'root' })
export class LocalOcrStateService {
  private readonly sessions = signal<ReadonlyMap<string, LocalOcrSession>>(new Map());
  private nextRunId = 1;

  begin(paymentId: string): number {
    const runId = this.nextRunId;
    this.nextRunId += 1;
    this.update(paymentId, {
      runId,
      paymentId,
      evidenceId: null,
      status: 'analyzing',
      failureReason: null,
      suggestion: null,
      timings: null,
    });
    return runId;
  }

  publish(
    paymentId: string,
    runId: number,
    suggestion: LocalOcrSuggestion,
    timings: LocalOcrTimings
  ): void {
    const current = this.sessions().get(paymentId);
    if (!current || current.runId !== runId) return;
    this.update(paymentId, {
      ...current,
      status: 'suggestion',
      failureReason: null,
      suggestion,
      timings,
    });
  }

  markUnavailable(
    paymentId: string,
    runId: number,
    timings: LocalOcrTimings | null,
    failureReason: LocalOcrFailureReason = 'worker_load_failed'
  ): void {
    const current = this.sessions().get(paymentId);
    if (!current || current.runId !== runId) return;
    this.update(paymentId, {
      ...current,
      status: 'unavailable',
      failureReason,
      suggestion: null,
      timings,
    });
  }

  attachEvidence(paymentId: string, evidenceId: string): void {
    const current = this.sessions().get(paymentId);
    if (!current) return;
    this.update(paymentId, { ...current, evidenceId });
  }

  getForPayment(paymentId: string): LocalOcrSession | null {
    return this.sessions().get(paymentId) ?? null;
  }

  getForEvidence(paymentId: string, evidenceId: string): LocalOcrSession | null {
    const current = this.sessions().get(paymentId);
    return current?.evidenceId === evidenceId ? current : null;
  }

  clearPayment(paymentId: string): void {
    const next = new Map(this.sessions());
    next.delete(paymentId);
    this.sessions.set(next);
  }

  clearAll(): void {
    this.sessions.set(new Map());
  }

  private update(paymentId: string, session: LocalOcrSession): void {
    const next = new Map(this.sessions());
    next.set(paymentId, session);
    this.sessions.set(next);
  }
}
