import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { getApiErrorMessage, ERROR_MESSAGES_ES } from './api-error-mapper';

describe('ApiErrorMapper', () => {
  it('should map known application codes to Spanish messages', () => {
    const codes = [
      'permission_denied',
      'business_access_denied',
      'shift_not_found',
      'shift_not_open',
      'shift_already_closed',
      'currency_mismatch',
      'sale_number_conflict',
      'sale_not_found',
      'sale_already_allocated',
      'payment_amount_mismatch',
      'idempotency_conflict',
      'idempotency_key_required',
      'cash_movement_not_reversible',
      'cash_movement_not_found',
      'active_shift_not_found',
      'cash_close_not_found',
      'invalid_money',
    ] as const;

    for (const code of codes) {
      const httpError = new HttpErrorResponse({
        error: { application_code: code, detail: 'Technical detail' },
        status: 409,
      });

      const message = getApiErrorMessage(httpError);
      expect(message).toBe(ERROR_MESSAGES_ES[code]);
    }
  });

  it('should map invalid_money with negative expected cash detail to clear Spanish message', () => {
    const httpError = new HttpErrorResponse({
      error: {
        application_code: 'invalid_money',
        detail: 'Payout or cash drop cannot reduce expected cash below 0.00.',
      },
      status: 422,
    });

    const message = getApiErrorMessage(httpError);
    expect(message).toBe('El movimiento dejaría la caja esperada por debajo de S/ 0.00.');
  });

  it('should map invalid_money with negative observed cash detail to clear Spanish message', () => {
    const httpError = new HttpErrorResponse({
      error: {
        application_code: 'invalid_money',
        detail: 'Observed cash cannot be negative.',
      },
      status: 422,
    });

    const message = getApiErrorMessage(httpError);
    expect(message).toBe('El efectivo observado no puede ser negativo.');
  });

  it('should return safe detail when application code is unknown', () => {
    const httpError = new HttpErrorResponse({
      error: { application_code: 'unknown_code', detail: 'El campo x es requerido.' },
      status: 422,
    });

    expect(getApiErrorMessage(httpError)).toBe('El campo x es requerido.');
  });

  it('should suppress unsafe SQL/Traceback details', () => {
    const httpError = new HttpErrorResponse({
      error: { detail: 'Traceback (most recent call last): sqlalchemy.exc.IntegrityError' },
      status: 500,
    });

    const msg = getApiErrorMessage(httpError);
    expect(msg).not.toContain('Traceback');
    expect(msg).not.toContain('sqlalchemy');
    expect(msg).toBe('Error en el servidor. Intente nuevamente en unos minutos.');
  });

  it('should handle network status 0 cleanly', () => {
    const httpError = new HttpErrorResponse({
      status: 0,
      statusText: 'Unknown Error',
    });

    expect(getApiErrorMessage(httpError)).toContain('No se pudo conectar con el servidor');
  });

  it('should fallback gracefully for non-HTTP errors', () => {
    expect(getApiErrorMessage(new Error('Custom error'))).toBe('Custom error');
    expect(getApiErrorMessage(null)).toBe('Ocurrió un error inesperado al procesar la operación.');
  });
});
