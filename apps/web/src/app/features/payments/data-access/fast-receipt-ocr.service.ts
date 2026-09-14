import { Injectable, inject, isDevMode, signal } from '@angular/core';

import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { LocalEvidenceOcrService } from './local-evidence-ocr.service';
import { createOcrDerivative } from '../utils/receipt-derivative';
import {
  ExtractedReceiptResult,
  ReceiptOcrPayload,
  extractGenericReceipt,
} from '../domain/generic-receipt-extractor';

export type FastOcrStatus = 'idle' | 'reading' | 'found' | 'review' | 'unreadable';

export interface FastOcrTimings {
  readonly derivativeMs: number;
  readonly networkOcrMs: number;
  readonly totalMs: number;
}

export interface FastOcrSession {
  readonly paymentId: string;
  readonly status: FastOcrStatus;
  readonly result?: ExtractedReceiptResult;
  readonly engineUsed?: 'edge' | 'fallback';
  readonly timings?: FastOcrTimings;
}

@Injectable({ providedIn: 'root' })
export class FastReceiptOcrService {
  private readonly config = inject<AppConfig | null>(APP_CONFIG, { optional: true });
  private readonly authSession = inject(AuthSessionService);
  private readonly localOcr = inject(LocalEvidenceOcrService);

  private readonly storagePrefix = 'qadra-fast-ocr:';
  private readonly sessions = signal<ReadonlyMap<string, FastOcrSession>>(this.restoreSessions());

  getSession(paymentId: string): FastOcrSession | undefined {
    return this.sessions().get(paymentId);
  }

  clearSession(paymentId: string): void {
    const next = new Map(this.sessions());
    next.delete(paymentId);
    this.sessions.set(next);
    this.removePersistedSession(paymentId);
  }

  /**
   * Fast receipt OCR flow:
   * 1. Sets status to 'reading' ("leyendo comprobante").
   * 2. Generates lightweight JPEG derivative in browser (max 1800px, <=900KB).
   * 3. Calls Supabase Edge Function `receipt-ocr` (OCR.space engine 2).
   * 4. Extracts fields with generic extractor.
   * 5. If OCR.space unavailable, gracefully falls back to local Tesseract.js.
   * 6. Emits 4 clean states: reading, found, review, unreadable.
   * 7. Logs dev instrumentation (derivative ms, network OCR ms, total ms) only in dev.
   */
  async processReceipt(paymentId: string, file: File): Promise<FastOcrSession> {
    const totalStartedAt = performance.now();

    // 1. Mark as reading and discard any stale result for this payment.
    this.removePersistedSession(paymentId);
    this.updateSession(paymentId, {
      paymentId,
      status: 'reading',
    });

    let derivativeMs = 0;
    let networkOcrMs = 0;
    let derivativeBlob: Blob = file;

    // 2. Create OCR derivative
    try {
      const derivativeStartedAt = performance.now();
      const derivative = await createOcrDerivative(file);
      derivativeMs = performance.now() - derivativeStartedAt;
      derivativeBlob = derivative.blob;
    } catch (err: unknown) {
      console.warn('[FastReceiptOcr] Derivative creation failed, attempting direct blob:', err);
    }

    let extracted: ExtractedReceiptResult | null = null;
    let engineUsed: 'edge' | 'fallback' = 'edge';

    // 3. Online path: Supabase Edge Function receipt-ocr
    if (this.canCallEdgeGateway()) {
      try {
        const netStartedAt = performance.now();
        const ocrPayload = await this.callEdgeGateway(derivativeBlob);
        networkOcrMs = performance.now() - netStartedAt;

        if (ocrPayload.parsedText && ocrPayload.parsedText.trim().length > 0) {
          extracted = extractGenericReceipt(ocrPayload);
        }
      } catch (err: unknown) {
        console.warn('[FastReceiptOcr] Edge OCR gateway call failed, falling back to local Tesseract:', err);
        extracted = null;
      }
    }

    // 4. Fallback: Local Tesseract.js (only if edge gateway failed or is unconfigured)
    if (!extracted) {
      engineUsed = 'fallback';
      try {
        const fallbackText = await this.localOcr.recognizeFallback(derivativeBlob);
        if (fallbackText && fallbackText.trim().length > 0) {
          extracted = extractGenericReceipt({ parsedText: fallbackText });
        }
      } catch (fallbackErr: unknown) {
        console.warn('[FastReceiptOcr] Fallback OCR also failed:', fallbackErr);
      }
    }

    const totalMs = performance.now() - totalStartedAt;

    // Dev instrumentation: only in development
    if (this.isDevelopment()) {
      console.info('[FastReceiptOcr] Dev Timings:', {
        derivativeMs: Math.round(derivativeMs),
        networkOcrMs: Math.round(networkOcrMs),
        totalMs: Math.round(totalMs),
        engineUsed,
      });
    }

    // 5. Determine clean 4-state output
    let finalStatus: FastOcrStatus;
    if (!extracted || (!extracted.amount && !extracted.operation_code && !extracted.counterparty)) {
      finalStatus = 'unreadable'; // State 4: no se pudo leer
    } else if (extracted.hasGaps || extracted.overallConfidence < 70) {
      finalStatus = 'review'; // State 3: revisar datos
    } else {
      finalStatus = 'found'; // State 2: datos encontrados
    }

    const finalSession: FastOcrSession = {
      paymentId,
      status: finalStatus,
      result: extracted ?? undefined,
      engineUsed,
      timings: {
        derivativeMs,
        networkOcrMs,
        totalMs,
      },
    };

    this.updateSession(paymentId, finalSession);
    return finalSession;
  }

  private canCallEdgeGateway(): boolean {
    return Boolean(this.config?.supabaseUrl && this.config.supabaseUrl.trim().length > 0);
  }

  private async callEdgeGateway(blob: Blob): Promise<ReceiptOcrPayload> {
    const baseUrl = (this.config?.supabaseUrl || '').replace(/\/+$/, '');
    const url = `${baseUrl}/functions/v1/receipt-ocr`;

    const formData = new FormData();
    formData.append('file', blob, 'receipt.jpg');

    const headers: Record<string, string> = {};
    if (this.config?.supabasePublishableKey) {
      headers['apikey'] = this.config.supabasePublishableKey;
    }

    const token = this.authSession.getAccessToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Edge OCR gateway returned ${response.status}`);
    }

    return (await response.json()) as ReceiptOcrPayload;
  }

  private isDevelopment(): boolean {
    return isDevMode() || this.config?.environment === 'development';
  }

  private updateSession(paymentId: string, session: FastOcrSession): void {
    const next = new Map(this.sessions());
    next.set(paymentId, session);
    this.sessions.set(next);

    if (session.status === 'found' || session.status === 'review' || session.status === 'unreadable') {
      this.persistSession(session);
    }
  }

  private restoreSessions(): ReadonlyMap<string, FastOcrSession> {
    const restored = new Map<string, FastOcrSession>();
    try {
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (!key?.startsWith(this.storagePrefix)) continue;
        const raw = sessionStorage.getItem(key);
        if (!raw) continue;
        const session = JSON.parse(raw) as FastOcrSession;
        if (session?.paymentId) restored.set(session.paymentId, session);
      }
    } catch {
      // Session storage is an optimization only; OCR still works without it.
    }
    return restored;
  }

  private persistSession(session: FastOcrSession): void {
    try {
      sessionStorage.setItem(`${this.storagePrefix}${session.paymentId}`, JSON.stringify(session));
    } catch {
      // Ignore storage restrictions/private mode failures.
    }
  }

  private removePersistedSession(paymentId: string): void {
    try {
      sessionStorage.removeItem(`${this.storagePrefix}${paymentId}`);
    } catch {
      // Ignore storage restrictions/private mode failures.
    }
  }
}
