import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Observable,
  Subject,
  catchError,
  finalize,
  map,
  of,
  shareReplay,
  switchMap,
  takeUntil,
  tap,
  throwError,
} from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import {
  BusinessCreateDto,
  BusinessCreateResponse,
  BusinessUpdateDto,
  CurrentBusiness,
  CurrentBusinessResponse,
  Permission,
  UserBusiness,
} from './current-business.model';
import { ActiveBusinessState } from './active-business-state.service';
import { ConnectivityService } from '../connectivity/connectivity.service';
import { InMemorySessionStore } from '../session/in-memory-session.store';
import { ShiftContextService } from '../shifts/shift-context.service';
import { ReconciliationStore } from '../../features/cash/data-access/reconciliation.store';
import { OperationalFeedService } from '../operations/operational-feed.service';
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
  private readonly reconciliationStore = inject(ReconciliationStore);
  private readonly operationalFeed = inject(OperationalFeedService);

  private inFlightBootstrap$: Observable<CurrentBusiness | null> | null = null;
  private readonly businessSelectionInvalidated$ = new Subject<void>();

  // Delegated reactive state signals and streams
  readonly bootstrapStatus = this.state.bootstrapStatus;
  readonly bootstrapStatus$ = this.state.bootstrapStatus$;
  readonly errorMessage = this.state.errorMessage;
  readonly availableBusinesses = this.state.availableBusinesses;
  readonly activeBusiness = this.state.activeBusiness;
  readonly activeBusinessId = this.state.activeBusinessId;
  readonly permissions = this.state.permissions;
  readonly role = this.state.role;
  readonly operatingMode = this.state.operatingMode;
  readonly workflowMode = this.state.workflowMode;
  readonly isFullMode = this.state.isFullMode;
  readonly isDigitalOnlyMode = this.state.isDigitalOnlyMode;
  readonly businessDisplayName = this.state.businessDisplayName;
  readonly isSoloMode = this.state.isSoloMode;
  readonly isTeamMode = this.state.isTeamMode;

  hasPermission(permission: Permission): boolean {
    return this.state.hasPermission(permission);
  }

  /**
   * Ensures business context bootstrap is running or completed.
   * Prevents duplicate in-flight requests during concurrent navigation / guard execution.
   */
  ensureBootstrapped(): Observable<CurrentBusiness | null> {
    if (this.state.bootstrapStatus() !== 'loading') {
      return of(this.state.activeBusiness());
    }
    return this.bootstrap();
  }

  /**
   * Application bootstrap lifecycle according to Section 3:
   * GET /businesses
   * - 0 businesses -> onboarding
   * - 1 business -> auto-select and load /businesses/current
   * - >1 businesses -> show selector or load last valid session business
   * Composed with switchMap to eliminate detached subscriptions.
   */
  bootstrap(): Observable<CurrentBusiness | null> {
    if (this.inFlightBootstrap$) {
      return this.inFlightBootstrap$;
    }

    this.state.setBootstrapStatus('loading');
    this.state.setErrorMessage(null);

    const bootstrap$ = this.listBusinesses().pipe(
      switchMap((businesses) => {
        this.state.setAvailableBusinesses(businesses);
        if (businesses.length === 0) {
          this.state.setBootstrapStatus('onboarding');
          return of(null);
        }

        if (businesses.length === 1) {
          return this.selectBusiness(businesses[0].id).pipe(
            catchError(() => of(null))
          );
        }

        const storedId = this.state.getStoredBusinessId();
        if (storedId && businesses.some((b) => b.id === storedId)) {
          return this.selectBusiness(storedId).pipe(
            catchError(() => of(null))
          );
        }

        this.state.setBootstrapStatus('selection');
        return of(null);
      }),
      catchError((err: unknown) => {
        this.state.setBootstrapStatus('error');
        const message = getApiErrorMessage(err, 'Error al consultar negocios disponibles');
        this.state.setErrorMessage(message);
        return of(null);
      }),
      finalize(() => {
        this.inFlightBootstrap$ = null;
      }),
      shareReplay(1)
    );

    this.inFlightBootstrap$ = bootstrap$;
    return bootstrap$;
  }

  /**
   * List businesses reachable through user's active memberships.
   * Does NOT send X-Business-Id.
   */
  listBusinesses(): Observable<readonly UserBusiness[]> {
    const url = `${this.config.apiBaseUrl}/businesses`;
    return this.http.get<readonly UserBusiness[]>(url).pipe(
      map((list) =>
        list.map((b) => ({
          ...b,
          workflow_mode: b.workflow_mode ?? 'FULL',
        }))
      )
    );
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
        workflow_mode: res.workflow_mode ?? 'FULL',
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

    this.businessSelectionInvalidated$.next();

    // INVARIANT: Reset tenant-scoped state to avoid data leakage
    this.sessionStore.clearTenantData();
    this.shiftContext.reset();
    this.reconciliationStore.reset();
    this.operationalFeed.invalidate();

    this.state.setActiveBusinessId(businessId);

    return this.getCurrentBusiness(businessId).pipe(
      switchMap((current) => {
        this.state.setActiveBusiness(current);
        const canProvision =
          current.permissions.includes('create_branch') &&
          current.permissions.includes('create_register');

        // DIGITAL_ONLY deliberately has no physical cash-shift dependency.
        // Do not provision registers or fabricate/open a shift just to capture Yape/Plin evidence.
        if (current.workflow_mode === 'DIGITAL_ONLY') {
          this.shiftContext.reset();
          return of(current);
        }

        return this.shiftContext
          .initShiftForBusiness(current.id, canProvision)
          .pipe(map(() => current));
      }),
      tap(() => {
        this.state.setBootstrapStatus('ready');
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
      }),
      takeUntil(this.businessSelectionInvalidated$)
    );
  }

  /**
   * Idempotent business creation via POST /businesses.
   * Requires stable Idempotency-Key.
   * Composed with switchMap to select active context without naked subscriptions.
   * Preserves idempotency and coherent state if POST succeeds but /current fails.
   */
  createBusiness(
    dto: BusinessCreateDto,
    idempotencyKey: string,
    autoSelect: boolean = true
  ): Observable<BusinessCreateResponse> {
    if (!this.connectivity.isOnline()) {
      return throwError(
        () => new Error('Sin conexión. No es posible registrar un nuevo negocio sin conexión.')
      );
    }

    const url = `${this.config.apiBaseUrl}/businesses`;
    const headers = new HttpHeaders().set('Idempotency-Key', idempotencyKey);

    return this.http.post<BusinessCreateResponse>(url, dto, { headers }).pipe(
      switchMap((created) => {
        const userBusiness: UserBusiness = {
          id: created.id,
          name: created.name,
          currency: created.currency,
          timezone: created.timezone,
          operating_mode: created.operating_mode,
          workflow_mode: created.workflow_mode ?? dto.workflow_mode ?? 'FULL',
          role: created.role,
        };
        const updatedList = [...this.state.availableBusinesses(), userBusiness];
        this.state.setAvailableBusinesses(updatedList);

        if (!autoSelect) {
          this.state.setActiveBusinessId(created.id);
          return of(created);
        }

        // Automatically select the new business as active via composition
        return this.selectBusiness(created.id).pipe(
          map(() => created),
          catchError(() => {
            // Business creation succeeded (201) and was registered.
            // But loading active context failed.
            // Do NOT retry POST or treat creation as failed.
            // State is already set to 'error' or 'selection' by selectBusiness.
            const fallbackMsg =
              'El negocio se registró, pero no pudimos cargarlo. Intenta volver a entrar.';
            this.state.setErrorMessage(fallbackMsg);
            return of(created);
          })
        );
      }),
      catchError((err: unknown) => {
        const msg = getApiErrorMessage(err, 'Error al registrar el negocio');
        this.state.setErrorMessage(msg);
        return throwError(() => err);
      })
    );
  }

  /**
   * Transitions from onboarding ready screen into operational shell.
   */
  enterActiveBusiness(): void {
    const activeId = this.state.activeBusinessId();
    if (activeId) {
      this.selectBusiness(activeId).subscribe();
    } else {
      this.state.setBootstrapStatus('ready');
    }
  }

  /**
   * Update active business settings via PATCH /businesses/current.
   */
  updateCurrentBusiness(dto: BusinessUpdateDto): Observable<CurrentBusiness> {
    if (!this.connectivity.isOnline()) {
      const offlineMsg = 'Sin conexión. Actualizar el negocio requiere conectividad.';
      this.state.setErrorMessage(offlineMsg);
      return throwError(() => new Error(offlineMsg));
    }

    const url = `${this.config.apiBaseUrl}/businesses/current`;
    return this.http.patch<CurrentBusinessResponse>(url, dto).pipe(
      map((res) => ({
        id: res.id,
        name: res.name,
        currency: res.currency,
        timezone: res.timezone,
        operating_mode: res.operating_mode,
        workflow_mode:
          res.workflow_mode ??
          this.state.activeBusiness()?.workflow_mode ??
          dto.workflow_mode ??
          'FULL',
        role: res.role,
        permissions: res.permissions,
        created_at: res.created_at,
        updated_at: res.updated_at,
        createdAt: res.created_at,
        updatedAt: res.updated_at,
      })),
      tap((updated) => {
        this.state.setActiveBusiness(updated);
        const updatedList = this.state.availableBusinesses().map((b) =>
          b.id === updated.id
            ? {
                ...b,
                name: updated.name,
                timezone: updated.timezone,
                operating_mode: updated.operating_mode,
                workflow_mode: updated.workflow_mode,
              }
            : b
        );
        this.state.setAvailableBusinesses(updatedList);
      }),
      catchError((err: unknown) => {
        const msg = getApiErrorMessage(err, 'Error al actualizar el negocio');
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
