import { RECEIPT_OCR_ENGINE, ReceiptOcrFailure } from './contract.ts';
import type { ReceiptOcrResult, ReceiptOcrWord } from './contract.ts';
import type { ReceiptImage } from './request-image.ts';

export const OCR_SPACE_ENDPOINT = 'https://api.ocr.space/parse/image';

/**
 * Engine 2 is Qadra's only OCR.space engine. Engine 3 is never called as an
 * automatic fallback and a request is never retried, so one browser capture
 * always costs exactly one Free API call.
 */
export const OCR_SPACE_OPTIONS = {
  OCREngine: '2',
  language: 'spa',
  isOverlayRequired: 'true',
  detectOrientation: 'true',
  isTable: 'true',
  scale: 'false',
} as const;

/** Provider exit codes that still carry usable text (1 = parsed, 2 = partial). */
const USABLE_EXIT_CODES = [1, 2] as const;

interface OcrSpaceWord {
  readonly WordText?: unknown;
  readonly Left?: unknown;
  readonly Top?: unknown;
  readonly Width?: unknown;
  readonly Height?: unknown;
}

interface OcrSpaceLine {
  readonly Words?: readonly OcrSpaceWord[];
}

interface OcrSpaceOverlay {
  readonly Lines?: readonly OcrSpaceLine[];
}

interface OcrSpaceParsedResult {
  readonly ParsedText?: unknown;
  readonly TextOrientation?: unknown;
  readonly FileParseExitCode?: unknown;
  readonly ErrorMessage?: unknown;
  readonly TextOverlay?: OcrSpaceOverlay;
}

export interface OcrSpaceResponse {
  readonly ParsedResults?: readonly OcrSpaceParsedResult[];
  readonly OCRExitCode?: unknown;
  readonly IsErroredOnProcessing?: unknown;
  readonly ErrorMessage?: unknown;
  readonly ErrorDetails?: unknown;
  readonly ProcessingTimeInMilliseconds?: unknown;
}

function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** OCR.space reports errors as either a string or an array of strings. */
function flattenProviderMessage(...values: readonly unknown[]): string {
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .map((value) => toText(value).trim())
    .filter((value) => value.length > 0)
    .join(' | ');
}

function normalizeWords(result: OcrSpaceParsedResult): ReceiptOcrWord[] {
  const lines = result.TextOverlay?.Lines ?? [];
  const words: ReceiptOcrWord[] = [];
  for (const line of lines) {
    for (const word of line.Words ?? []) {
      const text = toText(word.WordText);
      if (text.length === 0) {
        continue;
      }
      words.push({
        text,
        left: toNumber(word.Left),
        top: toNumber(word.Top),
        width: toNumber(word.Width),
        height: toNumber(word.Height),
      });
    }
  }
  return words;
}

export function buildOcrSpaceForm(image: ReceiptImage): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(OCR_SPACE_OPTIONS)) {
    form.append(key, value);
  }
  form.append('file', new Blob([image.bytes], { type: image.mimeType }), image.fileName);
  return form;
}

/**
 * Maps a raw OCR.space payload onto the Qadra contract.
 *
 * Only the fields the browser needs survive; overlay lines, searchable PDF URLs
 * and provider diagnostics are dropped. No payment semantics are derived here.
 */
export function normalizeOcrSpaceResponse(
  requestId: string,
  payload: OcrSpaceResponse,
): ReceiptOcrResult {
  const providerExitCode = toNumber(payload.OCRExitCode);
  const results = payload.ParsedResults ?? [];

  const erroredOnProcessing = payload.IsErroredOnProcessing === true;
  const usableExitCode = (USABLE_EXIT_CODES as readonly number[]).includes(providerExitCode);
  if (erroredOnProcessing || !usableExitCode || results.length === 0) {
    throw new ReceiptOcrFailure(
      'provider_error',
      502,
      'The OCR provider could not read this image.',
      flattenProviderMessage(
        payload.ErrorMessage,
        payload.ErrorDetails,
        ...results.map((result) => result.ErrorMessage),
      ) || `exitCode=${providerExitCode}`,
    );
  }

  const parsedText = results
    .map((result) => toText(result.ParsedText))
    .filter((text) => text.length > 0)
    .join('\n');

  const words = results.flatMap(normalizeWords);

  return {
    requestId,
    engine: RECEIPT_OCR_ENGINE,
    parsedText,
    orientation: toNumber(results[0]?.TextOrientation),
    words,
    processingMs: toNumber(payload.ProcessingTimeInMilliseconds),
    providerExitCode,
  };
}

export interface OcrSpaceCallOptions {
  readonly apiKey: string;
  readonly fetchImpl: typeof fetch;
  readonly timeoutMs: number;
  readonly endpoint?: string;
}

/**
 * Performs the single OCR.space call and returns the normalized result.
 *
 * The API key travels only in the request header and is never logged, echoed or
 * returned. On timeout the upstream request is aborted rather than left open.
 */
export async function extractWithOcrSpace(
  requestId: string,
  image: ReceiptImage,
  options: OcrSpaceCallOptions,
): Promise<ReceiptOcrResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  let response: Response;
  try {
    response = await options.fetchImpl(options.endpoint ?? OCR_SPACE_ENDPOINT, {
      method: 'POST',
      headers: { apikey: options.apiKey },
      body: buildOcrSpaceForm(image),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = controller.signal.aborted;
    throw new ReceiptOcrFailure(
      aborted ? 'provider_timeout' : 'provider_error',
      aborted ? 504 : 502,
      aborted ? 'The OCR provider did not answer in time.' : 'The OCR provider is unavailable.',
      error instanceof Error ? error.message : 'unknown transport error',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new ReceiptOcrFailure(
      'provider_error',
      502,
      'The OCR provider rejected the request.',
      `httpStatus=${response.status}`,
    );
  }

  let payload: OcrSpaceResponse;
  try {
    payload = (await response.json()) as OcrSpaceResponse;
  } catch (error) {
    throw new ReceiptOcrFailure(
      'provider_error',
      502,
      'The OCR provider returned an unreadable response.',
      error instanceof Error ? error.message : 'unknown decode error',
    );
  }

  return normalizeOcrSpaceResponse(requestId, payload);
}
