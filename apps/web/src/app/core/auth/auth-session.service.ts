import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { Session, User } from '@supabase/supabase-js';
import { Observable, catchError, finalize, from, map, of, shareReplay, throwError } from 'rxjs';

import { SUPABASE_CLIENT } from './supabase-client.token';
import { AuthState } from './auth-state.service';
import { ActiveBusinessState } from '../business/active-business-state.service';
import {
  AuthStatus,
  AuthUser,
  SignInCredentials,
  SignUpCredentials,
  SignUpResult,
  UserProfileUpdate,
} from './auth-session.model';
import { getAuthErrorMessage } from './auth-error-mapper';
import { buildAvatarPath, getAvatarValidationError, isOwnedAvatarPath } from './profile-avatar';

const AVATAR_BUCKET = 'avatars';
const AVATAR_SIGNED_URL_TTL_SECONDS = 60 * 60;

/**
 * Auth data-access boundary (AUTH-002). Owns every interaction with the
 * Supabase client: session restore, sign-in, password recovery, sign-out and
 * auth-state observation. Identity/session only — never resolves tenant/RBAC
 * state, which stays with `BusinessContextService` against FastAPI.
 */
@Injectable({
  providedIn: 'root',
})
export class AuthSessionService {
  private readonly client = inject(SUPABASE_CLIENT);
  private readonly state = inject(AuthState);
  private readonly businessState = inject(ActiveBusinessState);
  private readonly router = inject(Router);

  readonly status = this.state.status;
  readonly status$ = this.state.status$;
  readonly user = this.state.user;
  readonly errorMessage = this.state.errorMessage;
  readonly isAuthenticated = this.state.isAuthenticated;

  private inFlightRestore$: Observable<AuthStatus> | null = null;

  constructor() {
    if (!this.client) {
      this.state.setStatus('unauthenticated');
      return;
    }

    this.client.auth.onAuthStateChange((event, session) => {
      this.applySession(session);
      if (event === 'SIGNED_OUT') {
        this.router.navigate(['/login']);
      }
    });
  }

  ensureInitialized(): Observable<AuthStatus> {
    if (this.state.status() !== 'loading') {
      return of(this.state.status());
    }
    return this.restore();
  }

  private restore(): Observable<AuthStatus> {
    if (this.inFlightRestore$) {
      return this.inFlightRestore$;
    }

    if (!this.client) {
      this.state.setStatus('unauthenticated');
      return of('unauthenticated');
    }

    const client = this.client;
    const restore$ = from(client.auth.getSession()).pipe(
      map(({ data, error }) => {
        if (error) {
          this.state.setStatus('unauthenticated');
          return this.state.status();
        }
        this.applySession(data.session);
        return this.state.status();
      }),
      catchError(() => {
        this.state.setStatus('unauthenticated');
        return of(this.state.status());
      }),
      finalize(() => {
        this.inFlightRestore$ = null;
      }),
      shareReplay(1),
    );

    this.inFlightRestore$ = restore$;
    return restore$;
  }

  signIn(credentials: SignInCredentials): Observable<AuthUser> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    const client = this.client;
    this.state.setErrorMessage(null);

    return from(
      client.auth.signInWithPassword({
        email: credentials.email,
        password: credentials.password,
      }),
    ).pipe(
      map(({ data, error }) => {
        if (error) {
          throw error;
        }
        this.applySession(data.session);
        const user = this.state.user();
        if (!user) {
          throw new Error('No se pudo establecer la sesión.');
        }
        return user;
      }),
      catchError((err: unknown) => this.mapAuthError(err)),
    );
  }

  signInWithGoogle(redirectTo?: string): Observable<void> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    const client = this.client;
    this.state.setErrorMessage(null);

    return from(
      client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectTo || `${window.location.origin}/`,
        },
      }),
    ).pipe(
      map(({ error }) => {
        if (error) {
          throw error;
        }
      }),
      catchError((err: unknown) => this.mapAuthError(err)),
    );
  }

  /**
   * Client-side Supabase Auth sign-up (ACCOUNT-FLOW-001). Creates exactly
   * one person's identity — never a shared credential and never a business.
   * Business creation/OWNER membership stays with `BusinessContextService`
   * against FastAPI and only happens after this identity exists.
   *
   * `emailRedirectTo` is the URL Supabase sends the user to after they open
   * the confirmation link, so a `returnUrl` (e.g. an invitation link) can be
   * threaded through when the project requires email confirmation.
   */
  signUp(credentials: SignUpCredentials, emailRedirectTo?: string): Observable<SignUpResult> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    const client = this.client;
    this.state.setErrorMessage(null);

    return from(
      client.auth.signUp({
        email: credentials.email,
        password: credentials.password,
        options: emailRedirectTo ? { emailRedirectTo } : undefined,
      }),
    ).pipe(
      map(({ data, error }) => {
        if (error) {
          throw error;
        }
        if (data.session) {
          this.applySession(data.session);
          return { status: 'signed-in' as const };
        }
        // No session: either email confirmation is required, or Supabase's
        // anti-enumeration response for an already-registered email (a user
        // with no identities). Both must be handled identically by the UI.
        const alreadyRegistered =
          !!data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;
        return {
          status: alreadyRegistered
            ? ('already-registered' as const)
            : ('confirmation-required' as const),
        };
      }),
      catchError((err: unknown) => this.mapAuthError(err)),
    );
  }

  requestPasswordReset(email: string, redirectTo: string): Observable<void> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    this.state.setErrorMessage(null);
    return from(this.client.auth.resetPasswordForEmail(email, { redirectTo })).pipe(
      map(({ error }) => {
        if (error) {
          throw error;
        }
        return void 0;
      }),
      catchError((err: unknown) => this.mapAuthError(err)),
    );
  }

  updatePassword(password: string): Observable<void> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    this.state.setErrorMessage(null);
    return from(this.client.auth.updateUser({ password })).pipe(
      map(({ error }) => {
        if (error) {
          throw error;
        }
        return void 0;
      }),
      catchError((err: unknown) => this.mapAuthError(err)),
    );
  }

  updateProfile(profile: UserProfileUpdate): Observable<AuthUser> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    const fullName = profile.fullName.trim();
    if (fullName.length < 2 || fullName.length > 80) {
      return throwError(() => new Error('El nombre debe tener entre 2 y 80 caracteres.'));
    }

    const client = this.client;
    const metadata: Record<string, string> = {
      full_name: fullName,
      phone: profile.phone.trim(),
    };
    if (profile.avatarPath !== undefined) {
      const currentUser = this.state.user();
      if (!currentUser || !isOwnedAvatarPath(currentUser.id, profile.avatarPath)) {
        return throwError(() => new Error('La referencia de la foto de perfil no es válida.'));
      }
      metadata['avatar_path'] = profile.avatarPath;
    }

    this.state.setErrorMessage(null);
    return from(client.auth.updateUser({ data: metadata })).pipe(
      map(({ data, error }) => {
        if (error) {
          throw error;
        }
        if (!data.user) {
          throw new Error('No se pudo actualizar el perfil.');
        }
        const mapped = this.mapUser(data.user);
        this.state.setUser(mapped);
        return mapped;
      }),
      catchError((err: unknown) =>
        this.mapAuthError(
          err,
          'No se pudieron guardar los cambios del perfil. Intenta nuevamente.',
        ),
      ),
    );
  }

  uploadAvatar(file: File): Observable<string> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    const currentUser = this.state.user();
    if (!currentUser) {
      return throwError(() => new Error('Necesitas una sesión activa para actualizar tu foto.'));
    }
    const validationError = getAvatarValidationError(file);
    if (validationError) {
      return throwError(() => new Error(validationError));
    }

    const client = this.client;
    const objectPath = buildAvatarPath(currentUser.id, file.type);
    const bucket = client.storage.from(AVATAR_BUCKET);

    return from(
      bucket.upload(objectPath, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: true,
      }),
    ).pipe(
      map(({ error }) => {
        if (error) {
          throw error;
        }
        return objectPath;
      }),
      catchError((err: unknown) =>
        this.mapAuthError(
          err,
          'No se pudo subir la foto. El almacenamiento de avatares puede no estar disponible todavía.',
        ),
      ),
    );
  }

  getAvatarSignedUrl(avatarPath: string): Observable<string> {
    if (!this.client) {
      return throwError(
        () => new Error('Autenticación no configurada. Contacta al administrador.'),
      );
    }

    const currentUser = this.state.user();
    if (!currentUser || !isOwnedAvatarPath(currentUser.id, avatarPath)) {
      return throwError(() => new Error('La referencia de la foto de perfil no es válida.'));
    }

    return from(
      this.client.storage
        .from(AVATAR_BUCKET)
        .createSignedUrl(avatarPath, AVATAR_SIGNED_URL_TTL_SECONDS),
    ).pipe(
      map(({ data, error }) => {
        if (error || !data?.signedUrl) {
          throw error ?? new Error('Signed avatar URL missing');
        }
        return data.signedUrl;
      }),
      catchError((err: unknown) => this.mapAuthError(err, 'No se pudo cargar la foto de perfil.')),
    );
  }

  signOut(): Observable<void> {
    if (!this.client) {
      this.applySession(null);
      return of(void 0);
    }

    const client = this.client;
    return from(client.auth.signOut()).pipe(
      map(() => {
        this.applySession(null);
      }),
      catchError(() => {
        this.applySession(null);
        return of(void 0);
      }),
    );
  }

  getAccessToken(): string | null {
    return this.state.getAccessToken();
  }

  private mapAuthError(err: unknown, fallbackMessage?: string): Observable<never> {
    const message = getAuthErrorMessage(err, fallbackMessage);
    this.state.setErrorMessage(message);
    return throwError(() => new Error(message));
  }

  private applySession(session: Session | null): void {
    if (!session) {
      this.state.setAccessToken(null);
      this.state.setUser(null);
      this.state.setStatus('unauthenticated');
      this.businessState.clear();
      return;
    }

    this.state.setAccessToken(session.access_token);
    this.state.setUser(this.mapUser(session.user));
    this.state.setStatus('authenticated');
  }

  private mapUser(user: User): AuthUser {
    const metadata = user.user_metadata ?? {};
    const fullName = this.readMetadataString(metadata, 'full_name', 'name');
    const metadataPhone = this.readMetadataString(metadata, 'phone');
    const avatarPath = this.readMetadataString(metadata, 'avatar_path');
    const providerAvatarUrl = this.readMetadataString(metadata, 'avatar_url', 'picture');
    const phone = metadataPhone || user.phone || null;

    return {
      id: user.id,
      email: user.email ?? null,
      fullName: fullName ?? null,
      phone,
      avatarPath: avatarPath ?? null,
      ...(providerAvatarUrl ? { providerAvatarUrl } : {}),
    };
  }

  private readMetadataString(
    metadata: Record<string, unknown>,
    ...keys: readonly string[]
  ): string | undefined {
    for (const key of keys) {
      const value = metadata[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }
    return undefined;
  }
}
