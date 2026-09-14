import { isAuthError } from '@supabase/supabase-js';

/**
 * Maps Supabase Auth errors to safe, user-facing Spanish messages.
 * Never surfaces provider internals (status codes, request IDs, stack
 * traces) to the UI — mirrors the intent of `core/errors/api-error-mapper.ts`
 * for the identity boundary.
 */
export function getAuthErrorMessage(
  err: unknown,
  fallbackMessage: string = 'No se pudo iniciar sesión. Intenta nuevamente.'
): string {
  if (isAuthError(err)) {
    const status = err.status;
    const code = err.code;

    if (code === 'email_not_confirmed') {
      return 'Debes confirmar tu correo antes de iniciar sesión.';
    }
    if (code === 'user_already_exists') {
      // Anti-enumeration: does not confirm the email is registered, mirrors
      // the generic copy used by password-recovery requests.
      return 'Si esos datos ya están asociados a una cuenta, inicia sesión o recupera tu contraseña.';
    }
    if (code === 'weak_password') {
      return 'La contraseña no cumple los requisitos mínimos de seguridad.';
    }
    if (code === 'over_request_rate_limit' || status === 429) {
      return 'Demasiados intentos. Espera un momento antes de volver a intentar.';
    }
    if (code === 'invalid_credentials' || status === 400 || status === 401) {
      return 'Correo o contraseña incorrectos.';
    }
    if (status && status >= 500) {
      return 'El servicio de autenticación no está disponible. Intenta más tarde.';
    }
    return fallbackMessage;
  }

  if (err instanceof Error && err.message.toLowerCase().includes('fetch')) {
    return 'No se pudo conectar con el servicio de autenticación. Verifica tu conexión.';
  }

  return fallbackMessage;
}
