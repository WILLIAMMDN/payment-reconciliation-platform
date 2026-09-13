import { Injectable, computed, signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

import { AuthStatus, AuthUser } from './auth-session.model';

/**
 * Reactive state store for the Supabase auth boundary. Decoupled from the
 * Supabase client / HttpClient so guards and interceptors can depend on it
 * without pulling in orchestration logic (mirrors `ActiveBusinessState`).
 */
@Injectable({
  providedIn: 'root',
})
export class AuthState {
  private readonly statusSubject = new BehaviorSubject<AuthStatus>('loading');
  readonly status$ = this.statusSubject.asObservable();

  readonly status = signal<AuthStatus>('loading');
  readonly user = signal<AuthUser | null>(null);
  readonly errorMessage = signal<string | null>(null);

  /** Not exposed as a signal on purpose: read via `getAccessToken()` only when a request needs it. */
  private accessToken: string | null = null;

  readonly isAuthenticated = computed(() => this.status() === 'authenticated');

  setStatus(status: AuthStatus): void {
    this.status.set(status);
    this.statusSubject.next(status);
  }

  setUser(user: AuthUser | null): void {
    this.user.set(user);
  }

  setErrorMessage(message: string | null): void {
    this.errorMessage.set(message);
  }

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }
}
