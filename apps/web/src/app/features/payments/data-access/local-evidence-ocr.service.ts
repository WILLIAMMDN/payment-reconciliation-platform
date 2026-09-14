import { Injectable, OnDestroy, inject } from '@angular/core';
import type Tesseract from 'tesseract.js';

import { LocalOcrSuggestion, parseLocalOcrText } from '../domain/local-ocr';
import {
  LocalOcrFailureReason,
  LocalOcrStateService,
  LocalOcrTimings,
} from './local-ocr-state.service';

const OCR_MAX_DIMENSION = 1600;
const OCR_CONTRAST = 1.22;

export const LOCAL_OCR_ASSET_PATHS = {
  workerPath: '/assets/ocr/tesseract/worker.min.js',
  corePath: '/assets/ocr/tesseract/core',
  langPath: '/assets/ocr/tesseract/lang',
} as const;

export const TESSERACT_WORKER_URL = LOCAL_OCR_ASSET_PATHS.workerPath;
export const TESSERACT_CORE_URL = LOCAL_OCR_ASSET_PATHS.corePath;
export const TESSERACT_LANGUAGE_URL = LOCAL_OCR_ASSET_PATHS.langPath;

interface TesseractModuleShape {
  readonly createWorker?: typeof Tesseract.createWorker;
  readonly OEM?: typeof Tesseract.OEM;
  readonly PSM?: typeof Tesseract.PSM;
  readonly default?: TesseractModuleShape;
}

interface PreparedImage {
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
  readonly decodeMs: number;
  readonly preprocessMs: number;
}

interface PreprocessWorkerResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly image?: ArrayBuffer;
  readonly width?: number;
  readonly height?: number;
  readonly decodeMs?: number;
  readonly preprocessMs?: number;
}

interface PendingPreprocess {
  readonly resolve: (image: PreparedImage) => void;
  readonly reject: () => void;
}

@Injectable({ providedIn: 'root' })
export class LocalEvidenceOcrService implements OnDestroy {
  private readonly state = inject(LocalOcrStateService);
  private ocrWorkerPromise: Promise<Tesseract.Worker> | null = null;
  private preprocessWorker: Worker | null = null;
  private readonly pendingPreprocess = new Map<number, PendingPreprocess>();
  private preprocessRequestId = 1;
  private queue: Promise<void> = Promise.resolve();

  analyze(paymentId: string, file: File): void {
    const runId = this.state.begin(paymentId);
    if (!this.isSupported()) {
      this.state.markUnavailable(paymentId, runId, null, 'browser_unsupported');
      return;
    }

    const run = this.queue.then(() => this.execute(paymentId, runId, file));
    this.queue = run.catch(() => undefined);
  }

  /**
   * Fallback recognition using local Tesseract.js.
   * Invoked ONLY if the primary online OCR.space edge function is unavailable
   * or in future offline mode.
   */
  async recognizeFallback(image: Blob | File): Promise<string> {
    if (!this.isSupported()) {
      throw new Error('browser_unsupported');
    }
    const worker = await this.getOcrWorker();
    const result = await worker.recognize(image);
    return result.data.text || '';
  }

  ngOnDestroy(): void {
    this.preprocessWorker?.terminate();
    this.preprocessWorker = null;
    const worker = this.ocrWorkerPromise;
    this.ocrWorkerPromise = null;
    if (worker) {
      void worker.then((instance) => instance.terminate()).catch(() => undefined);
    }
  }

  private isSupported(): boolean {
    return (
      typeof Worker !== 'undefined' &&
      typeof WebAssembly !== 'undefined' &&
      typeof document !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    );
  }

  private async execute(paymentId: string, runId: number, file: File): Promise<void> {
    const totalStartedAt = performance.now();
    let decodeMs = 0;
    let preprocessMs = 0;
    let workerInitMs = 0;
    let ocrMs = 0;
    let parseMs = 0;
    const warmWorker = this.ocrWorkerPromise !== null;

    try {
      const prepared = await this.prepareImage(file);
      decodeMs = prepared.decodeMs;
      preprocessMs = prepared.preprocessMs;

      const initStartedAt = performance.now();
      const worker = await this.getOcrWorker();
      workerInitMs = performance.now() - initStartedAt;

      const ocrStartedAt = performance.now();
      const firstPass = await worker.recognize(prepared.blob);
      ocrMs += performance.now() - ocrStartedAt;

      const firstParseStartedAt = performance.now();
      let suggestion = parseLocalOcrText(firstPass.data.text);
      parseMs += performance.now() - firstParseStartedAt;

      const rectangle = this.targetedRectangle(suggestion, prepared.width, prepared.height);
      if (rectangle) {
        const targetedStartedAt = performance.now();
        const targeted = await worker.recognize(prepared.blob, { rectangle });
        ocrMs += performance.now() - targetedStartedAt;

        const targetedParseStartedAt = performance.now();
        suggestion = parseLocalOcrText(`${firstPass.data.text}\n${targeted.data.text}`);
        parseMs += performance.now() - targetedParseStartedAt;
      }

      this.state.publish(paymentId, runId, suggestion, {
        decodeMs,
        preprocessMs,
        workerInitMs,
        ocrMs,
        parseMs,
        totalMs: performance.now() - totalStartedAt,
        warmWorker,
      });
    } catch (err: unknown) {
      const failureReason = this.classifyError(err);
      console.warn(`[LocalEvidenceOcrService] Execution failed (${failureReason}):`, err);
      const timings: LocalOcrTimings = {
        decodeMs,
        preprocessMs,
        workerInitMs,
        ocrMs,
        parseMs,
        totalMs: performance.now() - totalStartedAt,
        warmWorker,
      };
      this.state.markUnavailable(paymentId, runId, timings, failureReason);
    }
  }

  private classifyError(err: unknown): LocalOcrFailureReason {
    if (err instanceof Error) {
      const msg = err.message.toLowerCase();
      if (msg.includes('image_decode') || msg.includes('canvas') || msg.includes('bitmap')) {
        return 'image_decode_failed';
      }
      if (msg.includes('wasm') || msg.includes('tesseractcore') || msg.includes('core')) {
        return 'wasm_load_failed';
      }
      if (msg.includes('language') || msg.includes('traineddata') || msg.includes('spa')) {
        return 'language_load_failed';
      }
      if (msg.includes('recogniz')) {
        return 'recognition_failed';
      }
    }
    return 'worker_load_failed';
  }

  private async getOcrWorker(): Promise<Tesseract.Worker> {
    if (!this.ocrWorkerPromise) {
      this.ocrWorkerPromise = this.createOcrWorker().catch((error: unknown) => {
        this.ocrWorkerPromise = null;
        throw error;
      });
    }
    return this.ocrWorkerPromise;
  }

  private async createOcrWorker(): Promise<Tesseract.Worker> {
    const rawModule = (await import('tesseract.js')) as unknown as TesseractModuleShape;
    const tesseract = rawModule.default ?? rawModule;
    const createWorker = tesseract.createWorker ?? rawModule.createWorker;
    const OEM = tesseract.OEM ?? rawModule.OEM;
    const PSM = tesseract.PSM ?? rawModule.PSM;

    if (!createWorker || !OEM || !PSM) {
      throw new Error('worker_load_failed: Required Tesseract.js symbols not found in imported module');
    }

    const worker = await createWorker('spa', OEM.LSTM_ONLY, {
      workerPath: TESSERACT_WORKER_URL,
      corePath: TESSERACT_CORE_URL,
      langPath: TESSERACT_LANGUAGE_URL,
      workerBlobURL: false,
      cachePath: 'qadra-local-ocr-spa-v1',
      cacheMethod: 'write',
    });
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: '1',
      user_defined_dpi: '150',
    });
    return worker;
  }

  private targetedRectangle(
    suggestion: LocalOcrSuggestion,
    width: number,
    height: number
  ): Tesseract.Rectangle | null {
    if (!suggestion.payment_method || suggestion.payment_method.confidence < 90) return null;

    if (!suggestion.amount) {
      return this.rectangle(width, height, 0.04, 0.58);
    }
    if (!suggestion.operation_code || !suggestion.occurred_at) {
      return this.rectangle(width, height, 0.42, 0.56);
    }
    if (!suggestion.recipient) {
      return this.rectangle(width, height, 0.12, 0.56);
    }
    return null;
  }

  private rectangle(
    width: number,
    height: number,
    topRatio: number,
    heightRatio: number
  ): Tesseract.Rectangle {
    return {
      left: 0,
      top: Math.round(height * topRatio),
      width,
      height: Math.max(1, Math.round(height * heightRatio)),
    };
  }

  private prepareImage(file: File): Promise<PreparedImage> {
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
      return this.prepareImageOnMainThread(file);
    }

    return this.prepareImageInWorker(file).catch(() => this.prepareImageOnMainThread(file));
  }

  private prepareImageInWorker(file: File): Promise<PreparedImage> {
    const worker = this.getPreprocessWorker();
    const id = this.preprocessRequestId;
    this.preprocessRequestId += 1;
    return new Promise<PreparedImage>((resolve, reject) => {
      this.pendingPreprocess.set(id, { resolve, reject });
      worker.postMessage({
        id,
        file,
        maxDimension: OCR_MAX_DIMENSION,
        contrast: OCR_CONTRAST,
      });
    });
  }

  private getPreprocessWorker(): Worker {
    if (!this.preprocessWorker) {
      this.preprocessWorker = new Worker(
        new URL('./local-ocr-preprocess.worker', import.meta.url),
        { type: 'module', name: 'qadra-ocr-preprocess' }
      );
      this.preprocessWorker.addEventListener('message', (event: MessageEvent<PreprocessWorkerResponse>) => {
        const response = event.data;
        const pending = this.pendingPreprocess.get(response.id);
        if (!pending) return;
        this.pendingPreprocess.delete(response.id);
        if (
          !response.ok ||
          !response.image ||
          response.width === undefined ||
          response.height === undefined
        ) {
          pending.reject();
          return;
        }
        pending.resolve({
          blob: new Blob([response.image], { type: 'image/png' }),
          width: response.width,
          height: response.height,
          decodeMs: response.decodeMs ?? 0,
          preprocessMs: response.preprocessMs ?? 0,
        });
      });
      this.preprocessWorker.addEventListener('error', () => {
        for (const pending of this.pendingPreprocess.values()) pending.reject();
        this.pendingPreprocess.clear();
        this.preprocessWorker?.terminate();
        this.preprocessWorker = null;
      });
    }
    return this.preprocessWorker;
  }

  private async prepareImageOnMainThread(file: File): Promise<PreparedImage> {
    const decodeStartedAt = performance.now();
    const image = await this.loadHtmlImage(file);
    const decodeMs = performance.now() - decodeStartedAt;
    const preprocessStartedAt = performance.now();

    const scale = Math.min(1, OCR_MAX_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!context) throw new Error('canvas_context_unavailable');

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);
    const pixels = imageData.data;
    for (let index = 0; index < pixels.length; index += 4) {
      const gray = Math.round(
        pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114
      );
      const contrasted = Math.max(
        0,
        Math.min(255, Math.round((gray - 128) * OCR_CONTRAST + 128))
      );
      pixels[index] = contrasted;
      pixels[index + 1] = contrasted;
      pixels[index + 2] = contrasted;
      pixels[index + 3] = 255;
    }
    context.putImageData(imageData, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject()), 'image/png');
    });

    return {
      blob,
      width,
      height,
      decodeMs,
      preprocessMs: performance.now() - preprocessStartedAt,
    };
  }

  private loadHtmlImage(file: File): Promise<HTMLImageElement> {
    const objectUrl = URL.createObjectURL(file);
    return new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('image_decode_failed'));
      };
      image.src = objectUrl;
    });
  }
}
