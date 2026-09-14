import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { parseLocalOcrText } from '../domain/local-ocr';
import {
  LOCAL_OCR_ASSET_PATHS,
  LocalEvidenceOcrService,
  TESSERACT_CORE_URL,
  TESSERACT_LANGUAGE_URL,
  TESSERACT_WORKER_URL,
} from './local-evidence-ocr.service';
import { LocalOcrStateService } from './local-ocr-state.service';

describe('LocalEvidenceOcrService', () => {
  // Test 1: rutas same-origin del worker/core/lang
  it('uses same-origin relative paths for worker, core and language model without external CDN', () => {
    expect(LOCAL_OCR_ASSET_PATHS.workerPath).toBe('/assets/ocr/tesseract/worker.min.js');
    expect(LOCAL_OCR_ASSET_PATHS.corePath).toBe('/assets/ocr/tesseract/core');
    expect(LOCAL_OCR_ASSET_PATHS.langPath).toBe('/assets/ocr/tesseract/lang');

    expect(TESSERACT_WORKER_URL).toBe('/assets/ocr/tesseract/worker.min.js');
    expect(TESSERACT_CORE_URL).toBe('/assets/ocr/tesseract/core');
    expect(TESSERACT_LANGUAGE_URL).toBe('/assets/ocr/tesseract/lang');

    // Invariant: No jsdelivr or third-party CDN dependency in runtime paths
    expect(TESSERACT_WORKER_URL).not.toContain('jsdelivr');
    expect(TESSERACT_CORE_URL).not.toContain('jsdelivr');
    expect(TESSERACT_LANGUAGE_URL).not.toContain('jsdelivr');

    expect(TESSERACT_WORKER_URL.startsWith('/assets/')).toBe(true);
    expect(TESSERACT_CORE_URL.startsWith('/assets/')).toBe(true);
    expect(TESSERACT_LANGUAGE_URL.startsWith('/assets/')).toBe(true);
  });

  // Test 2: fallback cuando createImageBitmap falla
  it('falls back to main thread decode when worker / createImageBitmap throws', async () => {
    const service = TestBed.inject(LocalEvidenceOcrService);

    // Spy on internal prepareImageOnMainThread
    const fallbackSpy = vi
      .spyOn(service as unknown as { prepareImageOnMainThread: (f: File) => Promise<unknown> }, 'prepareImageOnMainThread')
      .mockResolvedValue({
        blob: new Blob(['fake-image'], { type: 'image/png' }),
        width: 800,
        height: 600,
        decodeMs: 10,
        preprocessMs: 5,
      });

    // Mock prepareImageInWorker to fail (simulating environment without createImageBitmap or worker error)
    vi.spyOn(service as unknown as { prepareImageInWorker: (f: File) => Promise<unknown> }, 'prepareImageInWorker')
      .mockRejectedValue(new Error('createImageBitmap failed'));

    const dummyFile = new File(['dummy content'], 'receipt.jpg', { type: 'image/jpeg' });
    const prepared = await (service as unknown as { prepareImage: (f: File) => Promise<{ width: number }> }).prepareImage(dummyFile);

    expect(fallbackSpy).toHaveBeenCalledWith(dummyFile);
    expect(prepared.width).toBe(800);
  });

  // Test 3: worker warm reutilizable
  it('reuses warm worker instance across subsequent invocations', async () => {
    const service = TestBed.inject(LocalEvidenceOcrService);

    const mockWorker = {
      recognize: vi.fn().mockResolvedValue({ data: { text: 'Yape 25.00' } }),
      setParameters: vi.fn().mockResolvedValue({}),
      terminate: vi.fn().mockResolvedValue({}),
    };

    let createCallCount = 0;
    vi.spyOn(service as unknown as { createOcrWorker: () => Promise<unknown> }, 'createOcrWorker')
      .mockImplementation(async () => {
        createCallCount++;
        return mockWorker;
      });

    const getWorker = (service as unknown as { getOcrWorker: () => Promise<unknown> }).getOcrWorker.bind(service);

    const first = await getWorker();
    const second = await getWorker();

    expect(first).toBe(mockWorker);
    expect(second).toBe(mockWorker);
    expect(createCallCount).toBe(1);
  });

  // Test 4: error de worker/modelo no rompe upload al servidor
  it('contains worker or model loading failure safely as unavailable without throwing', async () => {
    const service = TestBed.inject(LocalEvidenceOcrService);
    const state = TestBed.inject(LocalOcrStateService);

    vi.spyOn(service as unknown as { isSupported: () => boolean }, 'isSupported').mockReturnValue(true);

    vi.spyOn(service as unknown as { getOcrWorker: () => Promise<unknown> }, 'getOcrWorker')
      .mockRejectedValue(new Error('language_load_failed: 404 for traineddata'));

    vi.spyOn(service as unknown as { prepareImage: (f: File) => Promise<unknown> }, 'prepareImage')
      .mockResolvedValue({
        blob: new Blob(['data'], { type: 'image/png' }),
        width: 100,
        height: 100,
        decodeMs: 2,
        preprocessMs: 3,
      });

    const dummyFile = new File(['test'], 'receipt.png', { type: 'image/png' });

    // analyze runs asynchronously in a queue, should never throw an unhandled rejection
    expect(() => service.analyze('payment-err-1', dummyFile)).not.toThrow();

    // Wait for the queue to flush
    await (service as unknown as { queue: Promise<void> }).queue;

    const session = state.getForPayment('payment-err-1');
    expect(session).not.toBeNull();
    expect(session?.status).toBe('unavailable');
    expect(session?.failureReason).toBe('language_load_failed');
  });

  // Test 5: siguiente intento puede recuperarse después de un fallo
  it('recovers on next attempt after a transient worker load error', async () => {
    const service = TestBed.inject(LocalEvidenceOcrService);
    const state = TestBed.inject(LocalOcrStateService);

    vi.spyOn(service as unknown as { isSupported: () => boolean }, 'isSupported').mockReturnValue(true);

    const mockWorker = {
      recognize: vi.fn().mockResolvedValue({ data: { text: 'Yape S/ 50.00' } }),
      setParameters: vi.fn().mockResolvedValue({}),
      terminate: vi.fn().mockResolvedValue({}),
    };

    let attempt = 0;
    vi.spyOn(service as unknown as { createOcrWorker: () => Promise<unknown> }, 'createOcrWorker')
      .mockImplementation(async () => {
        attempt++;
        if (attempt === 1) {
          throw new Error('transient_network_error');
        }
        return mockWorker;
      });

    vi.spyOn(service as unknown as { prepareImage: (f: File) => Promise<unknown> }, 'prepareImage')
      .mockResolvedValue({
        blob: new Blob(['data'], { type: 'image/png' }),
        width: 100,
        height: 100,
        decodeMs: 2,
        preprocessMs: 3,
      });

    const dummyFile = new File(['test'], 'receipt.png', { type: 'image/png' });

    // First attempt fails
    service.analyze('pay-recover-1', dummyFile);
    await (service as unknown as { queue: Promise<void> }).queue;
    expect(state.getForPayment('pay-recover-1')?.status).toBe('unavailable');

    // Second attempt succeeds
    service.analyze('pay-recover-2', dummyFile);
    await (service as unknown as { queue: Promise<void> }).queue;
    expect(state.getForPayment('pay-recover-2')?.status).toBe('suggestion');
    expect(state.getForPayment('pay-recover-2')?.suggestion?.payment_method?.value).toBe('YAPE');
  });

  // Test 6: dispose/terminate correcto
  it('terminates workers cleanly on ngOnDestroy', async () => {
    const service = TestBed.inject(LocalEvidenceOcrService);

    const mockWorker = {
      recognize: vi.fn(),
      setParameters: vi.fn(),
      terminate: vi.fn().mockResolvedValue({}),
    };

    (service as unknown as { ocrWorkerPromise: Promise<unknown> }).ocrWorkerPromise = Promise.resolve(mockWorker);

    const mockPreprocessWorker = {
      terminate: vi.fn(),
    };
    (service as unknown as { preprocessWorker: unknown }).preprocessWorker = mockPreprocessWorker;

    service.ngOnDestroy();

    expect(mockPreprocessWorker.terminate).toHaveBeenCalled();
    // Allow microtask to resolve worker termination
    await Promise.resolve();
    expect(mockWorker.terminate).toHaveBeenCalled();
  });

  // Test 7: parsing sigue funcionando
  it('parses Spanish receipt text accurately with payment method, amount and operation code', () => {
    const sampleReceiptText = `
      YAPE!
      ¡Enviaste un pago!
      S/ 45.50
      A: Bodega San José
      Fecha: 14 Sep 2026 - 10:15 am
      Número de operación: 98765432
    `;

    const suggestion = parseLocalOcrText(sampleReceiptText);

    expect(suggestion.payment_method?.value).toBe('YAPE');
    expect(suggestion.amount?.value).toBe('45.50');
    expect(suggestion.currency?.value).toBe('PEN');
    expect(suggestion.operation_code?.value).toBe('98765432');
  });
});
