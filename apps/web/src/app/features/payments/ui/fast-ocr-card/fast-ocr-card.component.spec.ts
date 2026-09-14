import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  CheckCircleOutline,
  EditOutline,
  ExclamationCircleOutline,
  InfoCircleOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';
import { beforeEach, describe, expect, it } from 'vitest';

import { FastOcrCardComponent } from './fast-ocr-card.component';
import { FastReceiptOcrService } from '../../data-access/fast-receipt-ocr.service';

describe('FastOcrCardComponent', () => {
  let component: FastOcrCardComponent;
  let fixture: ComponentFixture<FastOcrCardComponent>;
  let fastOcrService: FastReceiptOcrService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FastOcrCardComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          CheckCircleOutline,
          EditOutline,
          ExclamationCircleOutline,
          InfoCircleOutline,
          SyncOutline,
        ]),
        FastReceiptOcrService,
      ],
    }).compileComponents();

    fastOcrService = TestBed.inject(FastReceiptOcrService);
    fixture = TestBed.createComponent(FastOcrCardComponent);
    component = fixture.componentInstance;
    component.paymentId = 'test-pay-1';
  });

  it('renders immediate preview thumbnail when previewUrl is supplied', () => {
    component.previewUrl = 'blob:http://localhost/mock-preview';
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('img.evidence-thumbnail');
    expect(img).toBeTruthy();
    expect(img.getAttribute('src')).toBe('blob:http://localhost/mock-preview');
  });

  it('State 1: renders "Leyendo comprobante" when session is reading', () => {
    // Manually push reading session into fastOcrService
    (fastOcrService as unknown as { updateSession: (id: string, s: unknown) => void })['updateSession'](
      'test-pay-1',
      {
        paymentId: 'test-pay-1',
        status: 'reading',
      }
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Leyendo comprobante');
  });

  it('State 2: renders "Datos encontrados" with extracted values', () => {
    (fastOcrService as unknown as { updateSession: (id: string, s: unknown) => void })['updateSession'](
      'test-pay-1',
      {
        paymentId: 'test-pay-1',
        status: 'found',
        result: {
          payment_method: { value: 'YAPE', confidence: 95 },
          amount: { value: '25.00', confidence: 95 },
          currency: { value: 'PEN', confidence: 95 },
          operation_code: { value: '94817263', confidence: 92 },
          counterparty: { value: 'MARIA LOPEZ', confidence: 88 },
          occurred_at: { value: '2026-09-14 11:42', confidence: 90 },
          overallConfidence: 92,
          hasGaps: false,
        },
      }
    );
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Datos encontrados');
    expect(text).toContain('Yape');
    expect(text).toContain('S/ 25.00');
    expect(text).toContain('94817263');
    expect(text).toContain('MARIA LOPEZ');
  });

  it('State 3: renders "Revisar datos" when there are gaps', () => {
    (fastOcrService as unknown as { updateSession: (id: string, s: unknown) => void })['updateSession'](
      'test-pay-1',
      {
        paymentId: 'test-pay-1',
        status: 'review',
        result: {
          amount: { value: '40.00', confidence: 80 },
          currency: { value: 'PEN', confidence: 90 },
          overallConfidence: 65,
          hasGaps: true,
        },
      }
    );
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Revisar datos');
    expect(text).toContain('S/ 40.00');
    expect(fixture.nativeElement.querySelector('[data-testid="btn-fast-review"]')).toBeTruthy();
  });

  it('State 4: renders "No se pudo leer" without exposing technical errors', () => {
    (fastOcrService as unknown as { updateSession: (id: string, s: unknown) => void })['updateSession'](
      'test-pay-1',
      {
        paymentId: 'test-pay-1',
        status: 'unreadable',
      }
    );
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No se pudo leer');
    expect(text).toContain('Verifica los datos manualmente o intenta con otra foto');
    // Ensure technical strings do not leak
    expect(text).not.toContain('HTTP');
    expect(text).not.toContain('500');
  });
});
