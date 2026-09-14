# ADR-011 — Browser-local advisory OCR

Status: Superseded by ADR-012.

## Context

Server-side Tesseract extraction remains the authoritative evidence pipeline, but beta measurements showed a 27.25-second end-to-end result for a small payment screenshot. The capture UX needs an immediate, non-authoritative suggestion without introducing a native application or changing financial state.

## Decision

Add `tesseract.js` 7.0.0 as an exact web dependency for a first OCR pass in the browser.

- The package is dynamically imported only after a valid evidence image is selected.
- Tesseract runs in its own Web Worker and its worker is reused for the lifetime of the SPA session.
- A feature-owned preprocessing worker uses browser image decoding and `OffscreenCanvas` where available. It corrects EXIF orientation through browser decoding, caps the longest edge at 1600 pixels, and applies deterministic grayscale/contrast processing.
- Spanish fast trained data, worker, and WASM core URLs are versioned. Tesseract's IndexedDB model cache and the PWA/browser HTTP cache support warm runs without eager application loading.
- Parsed suggestions are held only in an in-memory Angular service. Raw OCR text and image contents are discarded after parsing and are never logged.
- The existing upload, outbox, worker, server extraction, human-review, and reconciliation behavior remains authoritative and unchanged. Local analysis never confirms funds.

## Dependency review

`tesseract.js` is a maintained browser/Node OCR library with built-in TypeScript declarations, Web Worker/WASM execution, and an Apache-2.0 license. Version 7.0.0 is pinned to prevent unreviewed runtime or CDN-path changes. Browser primitives are sufficient for preprocessing, so OpenCV or another image dependency is not added.

## Consequences

The first capture downloads the lazy JavaScript chunk, OCR worker, WASM core, and Spanish model, so first-run latency and bandwidth are higher than warm runs. Later captures reuse the live worker and cached model/runtime assets. Devices without the required Worker, WebAssembly, image-decoding, or canvas capabilities skip the local suggestion while the existing server fallback continues automatically.
