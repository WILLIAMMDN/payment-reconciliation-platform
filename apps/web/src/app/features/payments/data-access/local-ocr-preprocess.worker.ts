/// <reference lib="webworker" />

interface PreprocessRequest {
  readonly id: number;
  readonly file: Blob;
  readonly maxDimension: number;
  readonly contrast: number;
}

interface PreprocessSuccess {
  readonly id: number;
  readonly ok: true;
  readonly image: ArrayBuffer;
  readonly width: number;
  readonly height: number;
  readonly decodeMs: number;
  readonly preprocessMs: number;
}

interface PreprocessFailure {
  readonly id: number;
  readonly ok: false;
}

addEventListener('message', ({ data }: MessageEvent<PreprocessRequest>) => {
  void preprocess(data);
});

async function preprocess(request: PreprocessRequest): Promise<void> {
  let bitmap: ImageBitmap | null = null;
  try {
    const decodeStartedAt = performance.now();
    bitmap = await createImageBitmap(request.file, { imageOrientation: 'from-image' });
    const decodeMs = performance.now() - decodeStartedAt;
    const preprocessStartedAt = performance.now();

    const scale = Math.min(1, request.maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!context) throw new Error('canvas_context_unavailable');

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    const imageData = context.getImageData(0, 0, width, height);
    const pixels = imageData.data;
    for (let index = 0; index < pixels.length; index += 4) {
      const gray = Math.round(
        pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114
      );
      const contrasted = Math.max(
        0,
        Math.min(255, Math.round((gray - 128) * request.contrast + 128))
      );
      pixels[index] = contrasted;
      pixels[index + 1] = contrasted;
      pixels[index + 2] = contrasted;
      pixels[index + 3] = 255;
    }
    context.putImageData(imageData, 0, 0);

    const output = await canvas.convertToBlob({ type: 'image/png' });
    const image = await output.arrayBuffer();
    const response: PreprocessSuccess = {
      id: request.id,
      ok: true,
      image,
      width,
      height,
      decodeMs,
      preprocessMs: performance.now() - preprocessStartedAt,
    };
    postMessage(response, [image]);
  } catch {
    const response: PreprocessFailure = { id: request.id, ok: false };
    postMessage(response);
  } finally {
    bitmap?.close();
  }
}
