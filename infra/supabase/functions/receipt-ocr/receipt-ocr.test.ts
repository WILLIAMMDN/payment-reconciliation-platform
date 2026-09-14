import test from 'node:test';
import assert from 'node:assert/strict';

import { handleReceiptOcrRequest } from './handler.ts';
import type { ReceiptOcrResult } from './contract.ts';
import { OCR_SPACE_ENDPOINT, OCR_SPACE_OPTIONS } from './ocr-space.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function receiptPngBytes(): Uint8Array {
  // Signature plus a short IHDR-shaped tail; validation only reads the signature.
  return new Uint8Array([...PNG_SIGNATURE, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
}

function receiptRequest(): Request {
  const form = new FormData();
  form.append('file', new Blob([receiptPngBytes()], { type: 'image/png' }), 'receipt.png');
  return new Request('https://edge.local/receipt-ocr', {
    method: 'POST',
    headers: { authorization: 'Bearer session-token' },
    body: form,
  });
}

/** Trimmed but structurally faithful OCR.space engine-2 overlay payload. */
const OCR_SPACE_PAYLOAD = {
  ParsedResults: [
    {
      TextOverlay: {
        Lines: [
          {
            Words: [
              { WordText: 'Yapeaste', Left: 42, Top: 118, Height: 26, Width: 134 },
              { WordText: 'S/', Left: 60, Top: 160, Height: 40, Width: 30 },
            ],
            MaxHeight: 40,
            MinTop: 118,
          },
          {
            Words: [{ WordText: '25.00', Left: 96, Top: '160', Height: 40, Width: 118 }],
            MaxHeight: 40,
            MinTop: 160,
          },
        ],
        HasOverlay: true,
        Message: '',
      },
      TextOrientation: '0',
      FileParseExitCode: 1,
      ParsedText: 'Yapeaste S/ 25.00',
      ErrorMessage: '',
      ErrorDetails: '',
    },
  ],
  OCRExitCode: 1,
  IsErroredOnProcessing: false,
  ErrorMessage: '',
  ErrorDetails: '',
  ProcessingTimeInMilliseconds: '873',
  SearchablePDFURL: 'https://ocr.space/not-forwarded.pdf',
};

test('a receipt upload is normalized through the OCR.space engine-2 adapter', async () => {
  const calls: { url: string; apiKey: string | null; options: Record<string, string> }[] = [];

  const fetchImpl: typeof fetch = async (input, init) => {
    const body = init?.body as FormData;
    const options: Record<string, string> = {};
    for (const [key, value] of body.entries()) {
      if (typeof value === 'string') {
        options[key] = value;
      }
    }
    calls.push({
      url: String(input),
      apiKey: new Headers(init?.headers).get('apikey'),
      options,
    });
    return new Response(JSON.stringify(OCR_SPACE_PAYLOAD), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const response = await handleReceiptOcrRequest(receiptRequest(), {
    apiKey: 'test-ocrspace-key',
    fetchImpl,
    verifyUser: async () => ({ id: 'user-1' }),
    providerTimeoutMs: 1_000,
    allowedOrigins: [],
    newRequestId: () => 'req-1',
    now: () => 0,
    log: () => undefined,
  });

  assert.equal(response.status, 200);

  // Exactly one upstream call, on engine 2, with the key only in the header.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, OCR_SPACE_ENDPOINT);
  assert.equal(calls[0].apiKey, 'test-ocrspace-key');
  assert.deepEqual(calls[0].options, { ...OCR_SPACE_OPTIONS });

  const body = (await response.json()) as ReceiptOcrResult;
  assert.deepEqual(body, {
    requestId: 'req-1',
    engine: 'ocr-space-2',
    parsedText: 'Yapeaste S/ 25.00',
    orientation: 0,
    words: [
      { text: 'Yapeaste', left: 42, top: 118, width: 134, height: 26 },
      { text: 'S/', left: 60, top: 160, width: 30, height: 40 },
      { text: '25.00', left: 96, top: 160, width: 118, height: 40 },
    ],
    processingMs: 873,
    providerExitCode: 1,
  });
});
