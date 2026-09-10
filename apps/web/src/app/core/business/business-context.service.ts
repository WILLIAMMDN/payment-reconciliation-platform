import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, catchError, map, of, tap, throwError } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import {
  BusinessCreateDto,
  BusinessCreateResponse,
  CurrentBusiness,
  CurrentBusinessResponse,
  Permission,
  UserBusiness,
} from './current-business.model';
import { ActiveBusinessState } from './active-business-state.service';
import { ConnectivityService } from '../connectivity/connectivity.service';
import { InMemorySessionStore } from '../session/in-memory-session.store';
import { ShiftContextService } from '../shifts/shift-context.service';
import { getApiErrorMessage } from '../errors/api-error-mapper';

@Injectable({
  providedIn: 'root',
})
export class BusinessContextService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);
  private readonly state = inject(ActiveBusinessState);
  private readonly connectivity = inject(ConnectivityService);
  private readonly sessionStore = inject(InMemorySessionStore);
  private readonly shiftContext = inject(ShiftContextService);

  // Delegated reactive state signals
  readonly bootstrapStatus = this.state.bootstrapStatus;
  readonly errorMessage = this.state.errorMessage;
  readonly availableBusinesses = this.state.availableBusinesses;
  readonly activeBusiness = this.state.activeBusiness;
  readonly activeBusinessId = this.state.activeBusinessId;
  readonly permissions = this.state.permissions;
  readonly role = this.state.role;
  readonly operatingMode = this.state.operatingMode;
  readonly businessDisplayName = this.state.businessDisplayName;
  readonly isSoloMode = this.state.isSoloMode;
  readonly isTeamMode = this.state.isTeamMode;

  hasPermission(permission: Permission): boolean {
    return this.state.hasPermission(permission);
  }

  /**
   * Application bootstrap lifecycle according to Section 3:
   * GET /businesses
   * - 0 businesses -> onboarding
   * - 1 business -> auto-select and load /businesses/current
   * - >1 businesses -> show selector or load last valid session business
   */
  bootstrap(): Observable<CurrentBusiness | null> {
    this.state.setBootstrapStatus('loading');
    this.state.setErrorMessage(null);

    return this.listBusinesses().pipe(
      tap((businesses) => {
        this.state.setAvailableBusinesses(businesses);
        if (businesses.length === 0) {
          this.state.setBootstrapStatus('onboarding');
        } else if (businesses.length === 1) {
          this.selectBusiness(businesses[0].id).subscribe();
        } else {
          const storedId = this.state.getStoredBusinessId();
          if (storedId && businesses.some((b) => b.id === storedId)) {
            this.selectBusiness(storedId).subscribe();
          } else {
            this.state.setBootstrapStatus('selection');
          }
        }
      }),
      map(() => this.activeBusiness()),
      catchError((err: unknown) => {
        this.state.setBootstrapStatus('error');
        const message = getApiErrorMessage(err, 'Error al consultar negocios disponibles');
        this.state.setErrorMessage(message);
        return of(null);
      })
    );
  }

  /**
   * List businesses reachable through user's active memberships.
   * Does NOT send X-Business-Id.
   */
  listBusinesses(): Observable<readonly UserBusiness[]> {
    const url = `${this.config.apiBaseUrl}/businesses`;
    return this.http.get<readonly UserBusiness[]>(url);
  }

  /**
   * Load active business context from GET /businesses/current.
   */
  getCurrentBusiness(businessId?: string): Observable<CurrentBusiness> {
    const url = `${this.config.apiBaseUrl}/businesses/current`;
    let headers = new HttpHeaders();
    if (businessId) {
      headers = headers.set('X-Business-Id', businessId);
    }

    return this.http.get<CurrentBusinessResponse>(url, { headers }).pipe(
      map((res) => ({
        id: res.id,
        name: res.name,
        currency: res.currency,
        timezone: res.timezone,
        operating_mode: res.operating_mode,
        role: res.role,
        permissions: res.permissions,
        created_at: res.created_at,
        updated_at: res.updated_at,
        createdAt: res.created_at,
        updatedAt: res.updated_at,
      }))
    );
  }

  /**
   * Select a business as active context.
   * Cleans tenant-scoped state to prevent financial cross-contamination.
   * Invalidates active context if 403/404 is encountered.
   */
  selectBusiness(businessId: string): Observable<CurrentBusiness> {
    if (!this.connectivity.isOnline()) {
      const offlineMsg = 'Sin conexión. Cambiar de negocio requiere validar tus permisos con el servidor.';
      this.state.setErrorMessage(offlineMsg);
      return throwError(() => new Error(offlineMsg));
    }

    this.state.setBootstrapStatus('loading');
    this.state.setErrorMessage(null);

    // INVARIANT: Reset tenant-scoped state to avoid data leakage
    this.sessionStore.clearTenantData();
    this.shiftContext.reset();

    this.state.setActiveBusinessId(businessId);

    return this.getCurrentBusiness(businessId).pipe(
      tap((current) => {
        this.state.setActiveBusiness(current);
        this.state.setBootstrapStatus('ready');
        // Pre-load shift context for newly selected business
        this.shiftContext.loadCurrentShift().subscribe({
          error: () => {
            // Non-blocking shift initialization
          },
        });
      }),
      catchError((err: unknown) => {
        // Invalidate active context per Section 19
        this.state.setActiveBusiness(null);

        const status = (err as { status?: number })?.status;
        if (status === 403 || status === 404) {
          this.state.setBootstrapStatus('selection');
          this.state.setErrorMessage('El negocio seleccionado ya no está disponible o no tienes acceso.');
        } else {
          this.state.setBootstrapStatus('error');
          const msg = getApiErrorMessage(err, 'Error al cargar el contexto del negocio');
          this.state.setErrorMessage(msg);
        }

        return throwError(() => err);
      })
    );
  }

  /**
   * Idempotent business creation via POST /businesses.
   * Requires stable Idempotency-Key.
   */
  createBusiness(dto: BusinessCreateDto, idempotencyKey: string): Observable<BusinessCreateResponse> {
    if (!this.connectivity.isOnline()) {
      return throwError(
        () => new Error('Sin conexión. No es posible registrar un nuevo negocio sin conexión.')
      );
    }

    const url = `${this.config.apiBaseUrl}/businesses`;
    const headers = new HttpHeaders().set('Idempotency-Key', idempotencyKey);

    return this.http.post<BusinessCreateResponse>(url, dto, { headers }).pipe(
      tap((created) => {
        const userBusiness: UserBusiness = {
          id: created.id,
          name: created.name,
          currency: created.currency,
          timezone: created.timezone,
          operating_mode: created.operating_mode,
          role: created.role,
        };
        const updatedList = [...this.state.availableBusinesses(), userBusiness];
        this.state.setAvailableBusinesses(updatedList);
        // Automatically select the new business as active
        this.selectBusiness(created.id).subscribe();
      }),
      catchError((err: unknown) => {
        const msg = getApiErrorMessage(err, 'Error al registrar el negocio');
        this.state.setErrorMessage(msg);
        return throwError(() => err);
      })
    );
  }

  /**
   * Open the business selection screen.
   */
  openBusinessSelector(): void {
    if (!this.connectivity.isOnline()) {
      this.state.setErrorMessage('Sin conexión. Cambiar de negocio requiere conectividad.');
      return;
    }
    this.state.setBootstrapStatus('selection');
  }

  /**
   * Open the onboarding screen to create another business.
   */
  startOnboarding(): void {
    if (!this.connectivity.isOnline()) {
      this.state.setErrorMessage('Sin conexión. Crear un negocio requiere conectividad.');
      return;
    }
    this.state.setBootstrapStatus('onboarding');
  }
}
