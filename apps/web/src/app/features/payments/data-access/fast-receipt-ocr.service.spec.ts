import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FastReceiptOcrService } from './fast-receipt-ocr.service';
import { APP_CONFIG, AppConfig } from '../../../core/config/app-config.token';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { LocalEvidenceOcrService } from './local-evidence-ocr.service';

describe('FastReceiptOcrService', () => {
  let service: FastReceiptOcrService;
  let localOcrMock: {
    recognizeFallback: ReturnType<typeof vi.fn>;
  };
  let authSessionMock: {
    getAccessToken: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    // Stub Image for jsdom test runner
    vi.stubGlobal(
      'Image',
      class MockImage {
        naturalWidth = 1200;
        naturalHeight = 1600;
        onload: (() => void) | null = null;
        src = '';
        constructor() {
          setTimeout(() => this.onload?.(), 0);
        }
      }
    );

    localOcrMock = {
      recognizeFallback: vi.fn(),
    };
    authSessionMock = {
      getAccessToken: vi.fn().mockReturnValue('mock-jwt-token'),
    };

    const mockConfig: Partial<AppConfig> = {
      appName: 'Recon Platform',
      appVersion: '0.1.0',
      environment: 'development',
      apiBaseUrl: 'http://localhost:8000',
      telemetryEnabled: false,
      supabaseUrl: 'https://test-project.supabase.co',
      supabasePublishableKey: 'test-anon-key',
    };

    TestBed.configureTestingModule({
      providers: [
        FastReceiptOcrService,
        {
          provide: APP_CONFIG,
          useValue: mockConfig,
        },
        { provide: AuthSessionService, useValue: authSessionMock },
        { provide: LocalEvidenceOcrService, useValue: localOcrMock },
      ],
    });

    service = TestBed.inject(FastReceiptOcrService);
  });

  it('successfully extracts fields via mock receipt-ocr edge function', async () => {
    const mockApiResponse = {
      requestId: 'req-123',
      engine: 'ocr-space-2',
      parsedText: `
        ¡Yapeaste!
        S/ 35.00
        Para: JUAN CARLOS
        Número de operación: 11223344
        14 set 2026 - 12:00 pm
      `,
      words: [],
      processingMs: 800,
      providerExitCode: 1,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockApiResponse,
      })
    );

    const fakeFile = new File(['fake-img'], 'receipt.jpg', { type: 'image/jpeg' });
    const session = await service.processReceipt('pay-1', fakeFile);

    expect(session.status).toBe('found');
    expect(session.engineUsed).toBe('edge');
    expect(session.result?.amount?.value).toBe('35.00');
    expect(session.result?.operation_code?.value).toBe('11223344');
    expect(session.result?.payment_method?.value).toBe('YAPE');
    expect(session.timings).toBeDefined();
    expect(session.timings?.totalMs).toBeGreaterThanOrEqual(0);
  });

  it('falls back to local Tesseract when Edge OCR gateway returns error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
      })
    );

    localOcrMock.recognizeFallback.mockResolvedValue(`
      PLIN
      Monto: S/ 60.00
      Nro. op: 99887766
      Destino: PEDRO GOMEZ
    `);

    const fakeFile = new File(['fake-img'], 'receipt.jpg', { type: 'image/jpeg' });
    const session = await service.processReceipt('pay-2', fakeFile);

    expect(session.status).toBe('found');
    expect(session.engineUsed).toBe('fallback');
    expect(localOcrMock.recognizeFallback).toHaveBeenCalled();
    expect(session.result?.amount?.value).toBe('60.00');
    expect(session.result?.operation_code?.value).toBe('99887766');
  });

  it('marks status as unreadable when both edge and fallback yield no usable fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
      })
    );

    localOcrMock.recognizeFallback.mockResolvedValue('texto borroso sin nada util');

    const fakeFile = new File(['fake-img'], 'receipt.jpg', { type: 'image/jpeg' });
    const session = await service.processReceipt('pay-3', fakeFile);

    expect(session.status).toBe('unreadable');
  });
});
