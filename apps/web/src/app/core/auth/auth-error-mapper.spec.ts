import { AuthApiError, AuthError } from '@supabase/supabase-js';

import { getAuthErrorMessage } from './auth-error-mapper';

describe('getAuthErrorMessage', () => {
  it('maps invalid credentials to a safe Spanish message', () => {
    const err = new AuthApiError('Invalid login credentials', 400, 'invalid_credentials');
    expect(getAuthErrorMessage(err)).toBe('Correo o contraseña incorrectos.');
  });

  it('maps unconfirmed email to a safe Spanish message', () => {
    const err = new AuthApiError('Email not confirmed', 400, 'email_not_confirmed');
    expect(getAuthErrorMessage(err)).toBe('Debes confirmar tu correo antes de iniciar sesión.');
  });

  it('maps an already-registered sign-up without confirming the email exists', () => {
    const err = new AuthApiError('User already registered', 422, 'user_already_exists');
    const message = getAuthErrorMessage(err);
    expect(message).toBe(
      'Si esos datos ya están asociados a una cuenta, inicia sesión o recupera tu contraseña.'
    );
    expect(message.toLowerCase()).not.toContain('ya existe');
  });

  it('maps a weak sign-up password to a safe Spanish message', () => {
    const err = new AuthApiError('Password is too weak', 422, 'weak_password');
    expect(getAuthErrorMessage(err)).toBe(
      'La contraseña no cumple los requisitos mínimos de seguridad.'
    );
  });

  it('maps rate limiting to a safe Spanish message', () => {
    const err = new AuthApiError('Too many requests', 429, 'over_request_rate_limit');
    expect(getAuthErrorMessage(err)).toBe(
      'Demasiados intentos. Espera un momento antes de volver a intentar.'
    );
  });

  it('maps 5xx provider errors without leaking internals', () => {
    const err = new AuthApiError('Internal error: connection refused to postgres', 500, 'unexpected_failure');
    const message = getAuthErrorMessage(err);
    expect(message).toBe('El servicio de autenticación no está disponible. Intenta más tarde.');
    expect(message).not.toContain('postgres');
  });

  it('falls back to the provided fallback message for unmapped auth errors', () => {
    const err = new AuthError('Something odd happened', 418, 'unmapped_code');
    expect(getAuthErrorMessage(err, 'Fallback')).toBe('Fallback');
  });

  it('maps network/fetch failures to a connectivity message', () => {
    const err = new Error('Failed to fetch');
    expect(getAuthErrorMessage(err)).toBe(
      'No se pudo conectar con el servicio de autenticación. Verifica tu conexión.'
    );
  });

  it('returns the fallback message for unknown error shapes without leaking them', () => {
    expect(getAuthErrorMessage({ some: 'thing' }, 'Fallback genérico')).toBe('Fallback genérico');
  });
});
