/**
 * Qadra `receipt-ocr` gateway contract.
 *
 * This module is the single source of truth for what the browser sends and what
 * it receives. It is OCR only: no Yape/Plin/bank interpretation happens here and
 * no financial meaning is attached to the extracted text.
 */

export const RECEIPT_OCR_ENGINE = 'ocr-space-2' as const;

/**
 * OCR.space Free API rejects payloads above 1 MB. The browser is required to
 * send a derived image, so the gateway caps the contract below the provider
 * limit and leaves room for multipart framing.
 */
export const MAX_IMAGE_BYTES = 921_600;

/**
 * Formats the provider decodes reliably. WebP captures must be converted to
 * JPEG or PNG in the browser before upload.
 */
export const ACCEPTED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png'] as const;

export type ReceiptImageMimeType = (typeof ACCEPTED_IMAGE_MIME_TYPES)[number];

/** Multipart field the browser must use for the image part. */
export const RECEIPT_IMAGE_FIELD = 'file';

export interface ReceiptOcrWord {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Normalized success payload. Nothing else from the provider is forwarded. */
export interface ReceiptOcrResult {
  readonly requestId: string;
  readonly engine: typeof RECEIPT_OCR_ENGINE;
  readonly parsedText: string;
  readonly orientation: number;
  readonly words: readonly ReceiptOcrWord[];
  readonly processingMs: number;
  readonly providerExitCode: number;
}

export const RECEIPT_OCR_ERROR_CODES = [
  'method_not_allowed',
  'unauthorized',
  'invalid_request',
  'empty_file',
  'file_too_large',
  'unsupported_media_type',
  'provider_timeout',
  'provider_error',
  'gateway_misconfigured',
] as const;

export type ReceiptOcrErrorCode = (typeof RECEIPT_OCR_ERROR_CODES)[number];

/** Normalized failure payload. Provider diagnostics never reach the browser. */
export interface ReceiptOcrErrorResponse {
  readonly requestId: string;
  readonly error: {
    readonly code: ReceiptOcrErrorCode;
    readonly message: string;
  };
}

/** Transport-level failure carrying the client-safe code and HTTP status. */
export class ReceiptOcrFailure extends Error {
  readonly code: ReceiptOcrErrorCode;
  readonly status: number;
  /** Operator-only detail. Logged by the gateway, never serialized to the browser. */
  readonly detail: string;

  constructor(code: ReceiptOcrErrorCode, status: number, message: string, detail = '') {
    super(message);
    this.name = 'ReceiptOcrFailure';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}
