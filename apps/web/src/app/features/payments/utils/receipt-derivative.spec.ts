import { describe, expect, it, vi } from 'vitest';
import {
  OCR_MAX_BYTES,
  OCR_MAX_DIMENSION,
  createOcrDerivative,
} from './receipt-derivative';

describe('receipt-derivative', () => {
  it('defines max dimensions and bytes per the OCR gateway contract', () => {
    expect(OCR_MAX_DIMENSION).toBe(1800);
    expect(OCR_MAX_BYTES).toBe(921_600);
  });

  it('downscales and exports image within bounds when canvas APIs are present', async () => {
    // Mock canvas and image APIs in jsdom / test environment
    const fakeBlob = new Blob(['mock-jpeg-bytes'], { type: 'image/jpeg' });
    const mockCtx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: '',
      drawImage: vi.fn(),
    };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue(mockCtx),
      toBlob: vi.fn((cb: (b: Blob) => void) => cb(fakeBlob)),
    };

    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') return mockCanvas as unknown as HTMLCanvasElement;
      return document.createElement(tag);
    });

    // Mock HTMLImageElement
    vi.stubGlobal('Image', class MockImage {
      naturalWidth = 2400;
      naturalHeight = 3200;
      onload: (() => void) | null = null;
      src = '';
      constructor() {
        setTimeout(() => this.onload?.(), 0);
      }
    });

    const mockFile = new File(['fake-evidence'], 'receipt.jpg', { type: 'image/jpeg' });
    const result = await createOcrDerivative(mockFile, 1800, 921_600);

    expect(result.mimeType).toBe('image/jpeg');
    expect(result.sizeBytes).toBe(fakeBlob.size);
    expect(result.width).toBeLessThanOrEqual(1800);
    expect(result.height).toBeLessThanOrEqual(1800);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });
});
