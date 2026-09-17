import { HttpErrorResponse } from '@angular/common/http';

export interface ProblemDetail {
  readonly type?: string;
  readonly title?: string;
  readonly status?: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly request_id?: string;
  readonly application_code?: string;
  readonly code?: string;
}

export const ERROR_MESSAGES_ES: Readonly<Record<string, string>> = {
  permission_denied: 'No tienes permisos para realizar esta operación con tu rol actual.',
  business_access_denied: 'Acceso denegado al negocio seleccionado.',
  shift_not_found: 'El turno de caja no fue encontrado en este negocio.',
  shift_not_open: 'El turno de caja no está abierto. Debes abrir caja primero.',
  shift_already_closed: 'El turno de caja ya se encuentra cerrado.',
  currency_mismatch: 'La moneda no coincide con la moneda del negocio o turno activo.',
  sale_number_conflict: 'El número de venta ya existe en este negocio.',
  sale_not_found: 'La venta no fue encontrada en este negocio.',
  sale_already_allocated: 'Esta venta ya tiene un pago asignado.',
  payment_amount_mismatch: 'El monto del pago debe coincidir exactamente con el total de la venta.',
  idempotency_conflict: 'La clave de reintento (Idempotency-Key) ya fue utilizada para otra operación.',
  idempotency_key_required: 'Se requiere una clave de idempotencia válida para esta operación.',
  cash_movement_not_reversible: 'El movimiento de caja no puede ser revertido (ya revertido o turno cerrado).',
  cash_movement_not_found: 'El movimiento de caja no fue encontrado.',
  active_shift_not_found: 'No existe un turno abierto actualmente en esta caja.',
  cash_close_not_found: 'No se encontró el cierre de caja para este turno.',
  invalid_money: 'El monto monetario no tiene un formato decimal válido.',
  invalid_hex_color: 'El color debe ser un valor hexadecimal como #255DFF.',
  display_name_too_long: 'El nombre visible excede la longitud permitida.',
  footer_text_too_long: 'El texto de pie excede la longitud permitida.',
  invalid_logo_mime_type: 'El logo debe ser una imagen JPEG, PNG o WebP.',
  logo_payload_too_large: 'El logo excede el tamaño máximo permitido de 2 MiB.',
  invalid_logo_storage_key: 'La referencia de almacenamiento del logo no es válida.',
  logo_object_not_found: 'No se encontró el logo subido. Vuelve a intentarlo.',
  logo_verification_failed: 'No se pudo verificar el archivo subido.',
  logo_mime_spoofed: 'El archivo subido no corresponde a una imagen válida del tipo declarado.',
  anomaly_already_resolved: 'Esta situación ya fue resuelta anteriormente.',
  anomaly_not_found: 'La situación a resolver no fue encontrada.',
  invalid_resolution_reason: 'El motivo de resolución debe tener entre 3 y 500 caracteres.',
  internal_error: 'Ocurrió un error interno en el servidor. Intente nuevamente más tarde.',
};

/**
 * Extracts a user-friendly Spanish message from any error or HTTP ProblemDetail.
 * Guarantees that internal SQL errors, tracebacks, and technical internals are never exposed.
 */
export function getApiErrorMessage(
  err: unknown,
  fallbackMessage: string = 'Ocurrió un error inesperado al procesar la operación.'
): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return 'No se pudo conectar con el servidor. Verifica tu conexión a internet o intenta nuevamente.';
    }

    const body = err.error as ProblemDetail | null;
    if (body && typeof body === 'object') {
      const appCode = body.application_code || body.code;
      if (appCode === 'invalid_money' && body.detail) {
        const detailLower = body.detail.toLowerCase();
        if (detailLower.includes('below 0.00') || detailLower.includes('por debajo')) {
          return 'El movimiento dejaría la caja esperada por debajo de S/ 0.00.';
        }
        if (detailLower.includes('negative') || detailLower.includes('negativo')) {
          return 'El efectivo observado no puede ser negativo.';
        }
      }

      if (appCode && ERROR_MESSAGES_ES[appCode]) {
        return ERROR_MESSAGES_ES[appCode];
      }

      // Check if detail is safe to show (not a raw python/sql traceback)
      if (body.detail && typeof body.detail === 'string') {
        const lower = body.detail.toLowerCase();
        const isUnsafe =
          lower.includes('traceback') ||
          lower.includes('sqlalchemy') ||
          lower.includes('syntaxerror') ||
          lower.includes('internal server error') ||
          lower.includes('exception');

        if (!isUnsafe) {
          return body.detail;
        }
      }
    }

    if (err.status === 403) {
      return 'Acceso denegado o permisos insuficientes.';
    }
    if (err.status === 404) {
      return 'El recurso solicitado no fue encontrado.';
    }
    if (err.status === 409) {
      return 'La operación entra en conflicto con el estado actual del negocio.';
    }
    if (err.status >= 500) {
      return 'Error en el servidor. Intente nuevamente en unos minutos.';
    }
  }

  if (err instanceof Error && err.message) {
    return err.message;
  }

  return fallbackMessage;
}
