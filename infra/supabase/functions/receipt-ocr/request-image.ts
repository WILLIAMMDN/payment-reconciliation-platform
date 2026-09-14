import {
  ACCEPTED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  RECEIPT_IMAGE_FIELD,
  ReceiptOcrFailure,
} from './contract.ts';
import type { ReceiptImageMimeType } from './contract.ts';

export interface ReceiptImage {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mimeType: ReceiptImageMimeType;
  readonly fileName: string;
}

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) {
    return false;
  }
  return signature.every((byte, index) => bytes[index] === byte);
}

function detectMimeType(bytes: Uint8Array): ReceiptImageMimeType | null {
  if (startsWith(bytes, JPEG_SIGNATURE)) {
    return 'image/jpeg';
  }
  if (startsWith(bytes, PNG_SIGNATURE)) {
    return 'image/png';
  }
  return null;
}

function isAccepted(mimeType: string): mimeType is ReceiptImageMimeType {
  return (ACCEPTED_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
}

function declaredMimeType(part: File): string {
  return (part.type.split(';')[0] ?? '').trim().toLowerCase();
}

/**
 * Reads and validates the multipart image part.
 *
 * Every rejection is deliberate and happens before any provider call, so an
 * unusable capture never consumes the Free API quota.
 */
export async function readReceiptImage(request: Request): Promise<ReceiptImage> {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.startsWith('multipart/form-data')) {
    throw new ReceiptOcrFailure(
      'invalid_request',
      400,
      `Send the receipt as multipart/form-data with a "${RECEIPT_IMAGE_FIELD}" part.`,
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch (error) {
    throw new ReceiptOcrFailure(
      'invalid_request',
      400,
      'The multipart body could not be read.',
      error instanceof Error ? error.message : 'unknown multipart error',
    );
  }

  const part = form.get(RECEIPT_IMAGE_FIELD);
  if (!(part instanceof File)) {
    throw new ReceiptOcrFailure(
      'invalid_request',
      400,
      `Missing the "${RECEIPT_IMAGE_FIELD}" image part.`,
    );
  }

  if (part.size === 0) {
    throw new ReceiptOcrFailure('empty_file', 400, 'The uploaded image is empty.');
  }

  if (part.size > MAX_IMAGE_BYTES) {
    throw new ReceiptOcrFailure(
      'file_too_large',
      413,
      `The image exceeds ${MAX_IMAGE_BYTES} bytes. Downscale or recompress it in the browser before uploading.`,
    );
  }

  const declared = declaredMimeType(part);
  if (!isAccepted(declared)) {
    throw new ReceiptOcrFailure(
      'unsupported_media_type',
      415,
      declared === 'image/webp'
        ? 'WebP is not accepted. Convert the capture to JPEG or PNG in the browser before uploading.'
        : `Unsupported image type. Accepted types: ${ACCEPTED_IMAGE_MIME_TYPES.join(', ')}.`,
      `declared=${declared || 'none'}`,
    );
  }

  const bytes = new Uint8Array(await part.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new ReceiptOcrFailure('empty_file', 400, 'The uploaded image is empty.');
  }

  // A declared content type is not evidence. Only real JPEG/PNG bytes go upstream.
  const detected = detectMimeType(bytes);
  if (detected === null || detected !== declared) {
    throw new ReceiptOcrFailure(
      'unsupported_media_type',
      415,
      `The uploaded bytes are not a valid ${declared} image.`,
      `declared=${declared} detected=${detected ?? 'unknown'}`,
    );
  }

  return {
    bytes,
    mimeType: detected,
    fileName: detected === 'image/png' ? 'receipt.png' : 'receipt.jpg',
  };
}
