import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthApiError } from '@supabase/supabase-js';

import { AuthSessionService } from './auth-session.service';
import { SUPABASE_CLIENT } from './supabase-client.token';

describe('AuthSessionService', () => {
  describe('when Supabase is unconfigured (development)', () => {
    let service: AuthSessionService;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: SUPABASE_CLIENT, useValue: null }],
      });
      service = TestBed.inject(AuthSessionService);
    });

    it('reports permanently unauthenticated without contacting Supabase', () => {
      expect(service.status()).toBe('unauthenticated');
      expect(service.isAuthenticated()).toBe(false);
    });

    it('ensureInitialized resolves immediately to unauthenticated', () => {
      let resolved: string | undefined;
      service.ensureInitialized().subscribe((status) => (resolved = status));
      expect(resolved).toBe('unauthenticated');
    });

    it('signIn fails with a safe message when auth is not configured', () => {
      let capturedError: Error | undefined;
      service.signIn({ email: 'a@b.com', password: 'secret1' }).subscribe({
        error: (err: Error) => (capturedError = err),
      });
      expect(capturedError?.message).toContain('no configurada');
    });

    it('signUp fails with a safe message when auth is not configured', () => {
      let capturedError: Error | undefined;
      service.signUp({ email: 'a@b.com', password: 'secret123' }).subscribe({
        error: (err: Error) => (capturedError = err),
      });
      expect(capturedError?.message).toContain('no configurada');
    });

    it('password recovery fails safely when auth is not configured', () => {
      let capturedError: Error | undefined;
      service.requestPasswordReset('a@b.com', 'https://app.test/login?recovery=1').subscribe({
        error: (err: Error) => (capturedError = err),
      });
      expect(capturedError?.message).toContain('no configurada');
    });

    it('signInWithGoogle fails with a safe message when auth is not configured', () => {
      let capturedError: Error | undefined;
      service.signInWithGoogle().subscribe({
        error: (err: Error) => (capturedError = err),
      });
      expect(capturedError?.message).toContain('no configurada');
    });

    it('signOut clears local state even without a client', () => {
      let completed = false;
      service.signOut().subscribe(() => (completed = true));
      expect(completed).toBe(true);
      expect(service.status()).toBe('unauthenticated');
    });
  });

  describe('when Supabase is configured', () => {
    let service: AuthSessionService;
    let router: Router;
    let mockClient: {
      auth: {
        getSession: ReturnType<typeof vi.fn>;
        signInWithPassword: ReturnType<typeof vi.fn>;
        signUp: ReturnType<typeof vi.fn>;
        resetPasswordForEmail: ReturnType<typeof vi.fn>;
        updateUser: ReturnType<typeof vi.fn>;
        signInWithOAuth: ReturnType<typeof vi.fn>;
        signOut: ReturnType<typeof vi.fn>;
        onAuthStateChange: ReturnType<typeof vi.fn>;
      };
      storage: {
        from: ReturnType<typeof vi.fn>;
      };
    };
    let mockAvatarBucket: {
      upload: ReturnType<typeof vi.fn>;
      createSignedUrl: ReturnType<typeof vi.fn>;
    };
    let authStateChangeCallback: (event: string, session: unknown) => void;

    const fakeSession = {
      access_token: 'token-123',
      user: { id: 'user-1', email: 'owner@negocio.com' },
    };

    beforeEach(() => {
      mockAvatarBucket = {
        upload: vi.fn().mockResolvedValue({ data: { path: 'user-1/avatar.jpg' }, error: null }),
        createSignedUrl: vi.fn().mockResolvedValue({
          data: { signedUrl: 'https://storage.test/signed-avatar' },
          error: null,
        }),
      };
      mockClient = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
          signInWithPassword: vi.fn(),
          signUp: vi.fn(),
          resetPasswordForEmail: vi.fn().mockResolvedValue({ data: {}, error: null }),
          updateUser: vi.fn().mockResolvedValue({ data: {}, error: null }),
          signInWithOAuth: vi.fn().mockResolvedValue({ data: {}, error: null }),
          signOut: vi.fn().mockResolvedValue({ error: null }),
          onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
            authStateChangeCallback = cb;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
          }),
        },
        storage: {
          from: vi.fn().mockReturnValue(mockAvatarBucket),
        },
      };

      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: SUPABASE_CLIENT, useValue: mockClient }],
      });

      service = TestBed.inject(AuthSessionService);
      router = TestBed.inject(Router);
    });

    it('starts in loading status until session restore resolves', () => {
      expect(service.status()).toBe('loading');
    });

    it('restores an existing persisted session via ensureInitialized', () => {
      mockClient.auth.getSession.mockResolvedValue({ data: { session: fakeSession }, error: null });

      let resolved: string | undefined;
      service.ensureInitialized().subscribe((status) => (resolved = status));

      return Promise.resolve().then(() => {
        expect(resolved).toBe('authenticated');
        expect(service.user()).toEqual({
          id: 'user-1',
          email: 'owner@negocio.com',
          fullName: null,
          phone: null,
          avatarPath: null,
        });
        expect(service.getAccessToken()).toBe('token-123');
      });
    });

    it('reports unauthenticated when there is no persisted session', () => {
      let resolved: string | undefined;
      service.ensureInitialized().subscribe((status) => (resolved = status));

      return Promise.resolve().then(() => {
        expect(resolved).toBe('unauthenticated');
        expect(service.user()).toBeNull();
        expect(service.getAccessToken()).toBeNull();
      });
    });

    it('signs in and exposes the authenticated user', () => {
      mockClient.auth.signInWithPassword.mockResolvedValue({
        data: { session: fakeSession },
        error: null,
      });

      let resolvedUser: { id: string; email: string | null } | undefined;
      service.signIn({ email: 'owner@negocio.com', password: 'secret1' }).subscribe((user) => {
        resolvedUser = user;
      });

      return Promise.resolve().then(() => {
        expect(resolvedUser).toEqual({
          id: 'user-1',
          email: 'owner@negocio.com',
          fullName: null,
          phone: null,
          avatarPath: null,
        });
        expect(service.isAuthenticated()).toBe(true);
      });
    });

    it('projects Qadra profile metadata defensively from an existing session', () => {
      authStateChangeCallback('SIGNED_IN', {
        access_token: 'token-profile',
        user: {
          id: 'user-1',
          email: 'owner@negocio.com',
          user_metadata: {
            full_name: '  Ana Torres  ',
            phone: ' +51 999 888 777 ',
            avatar_path: 'user-1/avatar.webp',
          },
        },
      });

      expect(service.user()).toEqual({
        id: 'user-1',
        email: 'owner@negocio.com',
        fullName: 'Ana Torres',
        phone: '+51 999 888 777',
        avatarPath: 'user-1/avatar.webp',
      });
    });

    it('uses Google name and picture only as non-destructive display fallbacks', () => {
      authStateChangeCallback('SIGNED_IN', {
        access_token: 'token-google',
        user: {
          id: 'user-1',
          email: 'google@example.com',
          user_metadata: {
            name: 'Google Name',
            picture: 'https://provider.test/avatar.png',
          },
        },
      });

      expect(service.user()).toMatchObject({
        fullName: 'Google Name',
        avatarPath: null,
        providerAvatarUrl: 'https://provider.test/avatar.png',
      });
    });

    it('updates full_name and phone in Supabase user metadata', async () => {
      authStateChangeCallback('SIGNED_IN', fakeSession);
      mockClient.auth.updateUser.mockResolvedValue({
        data: {
          user: {
            id: 'user-1',
            email: 'owner@negocio.com',
            user_metadata: { full_name: 'Ana Torres', phone: '+51 999 888 777' },
          },
        },
        error: null,
      });

      let updatedName: string | null | undefined;
      service
        .updateProfile({ fullName: ' Ana Torres ', phone: ' +51 999 888 777 ' })
        .subscribe((user) => (updatedName = user.fullName));
      await Promise.resolve();

      expect(mockClient.auth.updateUser).toHaveBeenCalledWith({
        data: { full_name: 'Ana Torres', phone: '+51 999 888 777' },
      });
      expect(updatedName).toBe('Ana Torres');
    });

    it('returns a recoverable message when Supabase rejects a profile update', async () => {
      authStateChangeCallback('SIGNED_IN', fakeSession);
      mockClient.auth.updateUser.mockResolvedValue({
        data: { user: null },
        error: new Error('provider unavailable'),
      });

      let capturedError: Error | undefined;
      service.updateProfile({ fullName: 'Ana Torres', phone: '' }).subscribe({
        error: (error: Error) => (capturedError = error),
      });
      await Promise.resolve();

      expect(capturedError?.message).toContain('No se pudieron guardar');
    });

    it('uploads an avatar only to the authenticated user path in the private avatars bucket', async () => {
      authStateChangeCallback('SIGNED_IN', fakeSession);
      const file = new File(['avatar'], 'photo.jpeg', { type: 'image/jpeg' });
      let uploadedPath: string | undefined;

      service.uploadAvatar(file).subscribe((path) => (uploadedPath = path));
      await Promise.resolve();

      expect(mockClient.storage.from).toHaveBeenCalledWith('avatars');
      expect(mockAvatarBucket.upload).toHaveBeenCalledWith(
        'user-1/avatar.jpg',
        file,
        expect.objectContaining({ upsert: true, contentType: 'image/jpeg' }),
      );
      expect(uploadedPath).toBe('user-1/avatar.jpg');
    });

    it('never accepts an avatar_path belonging to another user', () => {
      authStateChangeCallback('SIGNED_IN', fakeSession);
      let capturedError: Error | undefined;

      service
        .updateProfile({
          fullName: 'Ana Torres',
          phone: '',
          avatarPath: 'user-2/avatar.jpg',
        })
        .subscribe({ error: (error: Error) => (capturedError = error) });

      expect(mockClient.auth.updateUser).not.toHaveBeenCalled();
      expect(capturedError?.message).toContain('no es válida');
    });

    it('generates a signed URL dynamically for an owned avatar path', async () => {
      authStateChangeCallback('SIGNED_IN', fakeSession);
      let signedUrl: string | undefined;

      service.getAvatarSignedUrl('user-1/avatar.png').subscribe((url) => (signedUrl = url));
      await Promise.resolve();

      expect(mockAvatarBucket.createSignedUrl).toHaveBeenCalledWith('user-1/avatar.png', 3600);
      expect(signedUrl).toBe('https://storage.test/signed-avatar');
    });

    it('maps sign-in failures to a safe message and does not authenticate', () => {
      mockClient.auth.signInWithPassword.mockResolvedValue({
        data: { session: null },
        error: new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'),
      });

      let capturedError: Error | undefined;
      service.signIn({ email: 'owner@negocio.com', password: 'wrong' }).subscribe({
        error: (err: Error) => (capturedError = err),
      });

      return Promise.resolve().then(() => {
        expect(capturedError?.message).toBe('Correo o contraseña incorrectos.');
        expect(service.isAuthenticated()).toBe(false);
        expect(service.errorMessage()).toBe('Correo o contraseña incorrectos.');
      });
    });

    it('signUp authenticates immediately when Supabase returns a session (email confirmation off)', () => {
      mockClient.auth.signUp.mockResolvedValue({
        data: { session: fakeSession, user: fakeSession.user },
        error: null,
      });

      let result: { status: string } | undefined;
      service
        .signUp({ email: 'owner@negocio.com', password: 'secret123' }, 'https://app.test/login')
        .subscribe((r) => (result = r));

      return Promise.resolve().then(() => {
        expect(result).toEqual({ status: 'signed-in' });
        expect(service.isAuthenticated()).toBe(true);
        expect(mockClient.auth.signUp).toHaveBeenCalledWith({
          email: 'owner@negocio.com',
          password: 'secret123',
          options: { emailRedirectTo: 'https://app.test/login' },
        });
      });
    });

    it('signUp reports confirmation-required without authenticating when no session is returned', () => {
      mockClient.auth.signUp.mockResolvedValue({
        data: { session: null, user: { id: 'user-2', identities: [{ id: 'identity-1' }] } },
        error: null,
      });

      let result: { status: string } | undefined;
      service
        .signUp({ email: 'new@negocio.com', password: 'secret123' })
        .subscribe((r) => (result = r));

      return Promise.resolve().then(() => {
        expect(result).toEqual({ status: 'confirmation-required' });
        expect(service.isAuthenticated()).toBe(false);
      });
    });

    it('signUp reports already-registered (anti-enumeration) for a user with no identities', () => {
      mockClient.auth.signUp.mockResolvedValue({
        data: { session: null, user: { id: 'user-3', identities: [] } },
        error: null,
      });

      let result: { status: string } | undefined;
      service
        .signUp({ email: 'existing@negocio.com', password: 'secret123' })
        .subscribe((r) => (result = r));

      return Promise.resolve().then(() => {
        expect(result).toEqual({ status: 'already-registered' });
        expect(service.isAuthenticated()).toBe(false);
      });
    });

    it('maps sign-up failures to a safe message and does not authenticate', () => {
      mockClient.auth.signUp.mockResolvedValue({
        data: { session: null, user: null },
        error: new AuthApiError('Password is too weak', 422, 'weak_password'),
      });

      let capturedError: Error | undefined;
      service.signUp({ email: 'owner@negocio.com', password: 'weak' }).subscribe({
        error: (err: Error) => (capturedError = err),
      });

      return Promise.resolve().then(() => {
        expect(capturedError?.message).toBe(
          'La contraseña no cumple los requisitos mínimos de seguridad.',
        );
        expect(service.isAuthenticated()).toBe(false);
      });
    });

    it('requests a password reset using the supplied safe redirect URL', () => {
      const redirectTo = 'https://app.test/login?recovery=1';
      let completed = false;

      service.requestPasswordReset('owner@negocio.com', redirectTo).subscribe(() => {
        completed = true;
      });

      return Promise.resolve().then(() => {
        expect(completed).toBe(true);
        expect(mockClient.auth.resetPasswordForEmail).toHaveBeenCalledWith('owner@negocio.com', {
          redirectTo,
        });
      });
    });

    it('updates the password through the authenticated recovery session', () => {
      let completed = false;
      service.updatePassword('new-secret-123').subscribe(() => (completed = true));

      return Promise.resolve().then(() => {
        expect(completed).toBe(true);
        expect(mockClient.auth.updateUser).toHaveBeenCalledWith({
          password: 'new-secret-123',
        });
      });
    });

    it('clears session and calls Supabase signOut on sign-out', () => {
      mockClient.auth.getSession.mockResolvedValue({ data: { session: fakeSession }, error: null });
      service.ensureInitialized().subscribe();

      return Promise.resolve().then(() => {
        expect(service.isAuthenticated()).toBe(true);

        let completed = false;
        service.signOut().subscribe(() => (completed = true));

        return Promise.resolve().then(() => {
          expect(completed).toBe(true);
          expect(mockClient.auth.signOut).toHaveBeenCalled();
          expect(service.isAuthenticated()).toBe(false);
          expect(service.getAccessToken()).toBeNull();
        });
      });
    });

    it('navigates to /login when Supabase reports SIGNED_OUT', () => {
      const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

      authStateChangeCallback('SIGNED_OUT', null);

      expect(navigateSpy).toHaveBeenCalledWith(['/login']);
      expect(service.isAuthenticated()).toBe(false);
    });

    it('signInWithGoogle calls signInWithOAuth with google provider and redirectTo', () => {
      mockClient.auth.signInWithOAuth.mockResolvedValue({
        data: { url: 'https://accounts.google.com/o/oauth2/v2/auth' },
        error: null,
      });

      let completed = false;
      service.signInWithGoogle('https://app.test/custom').subscribe(() => {
        completed = true;
      });

      return Promise.resolve().then(() => {
        expect(mockClient.auth.signInWithOAuth).toHaveBeenCalledWith({
          provider: 'google',
          options: {
            redirectTo: 'https://app.test/custom',
          },
        });
        expect(completed).toBe(true);
      });
    });
  });
});
