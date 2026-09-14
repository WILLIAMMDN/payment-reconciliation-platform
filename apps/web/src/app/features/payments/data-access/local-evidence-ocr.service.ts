import { Injectable, OnDestroy, inject } from '@angular/core';

import { LocalOcrSuggestion, parseLocalOcrText } from '../domain/local-ocr';
import { LocalOcrStateService, LocalOcrTimings } from './local-ocr-state.service';

const OCR_MAX_DIMENSION = 1600;
const OCR_CONTRAST = 1.22;
const TESSERACT_WORKER_URL =
  'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js';
const TESSERACT_CORE_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0';
const TESSERACT_LANGUAGE_URL =
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa/4.0.0_best_int';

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
      this.state.markUnavailable(paymentId, runId, null);
      return;
    }

    const run = this.queue.then(() => this.execute(paymentId, runId, file));
    this.queue = run.catch(() => undefined);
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
    } catch {
      const timings: LocalOcrTimings = {
        decodeMs,
        preprocessMs,
        workerInitMs,
        ocrMs,
        parseMs,
        totalMs: performance.now() - totalStartedAt,
        warmWorker,
      };
      this.state.markUnavailable(paymentId, runId, timings);
    }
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
    const tesseract = await import('tesseract.js/dist/tesseract.esm.min.js');
    const worker = await tesseract.createWorker('spa', tesseract.OEM.LSTM_ONLY, {
      workerPath: TESSERACT_WORKER_URL,
      corePath: TESSERACT_CORE_URL,
      langPath: TESSERACT_LANGUAGE_URL,
      cachePath: 'qadra-local-ocr-spa-v1',
      cacheMethod: 'write',
    });
    await worker.setParameters({
      tessedit_pageseg_mode: tesseract.PSM.SPARSE_TEXT,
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
