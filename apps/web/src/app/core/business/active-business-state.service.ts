import { Injectable, computed, signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  BusinessWorkflowMode,
  CurrentBusiness,
  Permission,
  UserBusiness,
} from './current-business.model';

export type BootstrapStatus =
  | 'loading'
  | 'onboarding'
  | 'selection'
  | 'ready'
  | 'error';

export const STORAGE_ACTIVE_BUSINESS_ID = 'recon_active_business_id';

/**
 * Reactive state store for active business context.
 * Decoupled from HttpClient to avoid circular dependency in HTTP interceptors.
 */
@Injectable({
  providedIn: 'root',
})
export class ActiveBusinessState {
  private readonly bootstrapStatusSubject = new BehaviorSubject<BootstrapStatus>('loading');
  readonly bootstrapStatus$ = this.bootstrapStatusSubject.asObservable();

  readonly bootstrapStatus = signal<BootstrapStatus>('loading');
  readonly errorMessage = signal<string | null>(null);
  readonly availableBusinesses = signal<readonly UserBusiness[]>([]);
  readonly activeBusiness = signal<CurrentBusiness | null>(null);
  readonly activeBusinessId = signal<string | null>(null);

  readonly permissions = computed<readonly Permission[]>(
    () => this.activeBusiness()?.permissions ?? []
  );

  readonly role = computed(() => this.activeBusiness()?.role ?? null);

  readonly operatingMode = computed(
    () => this.activeBusiness()?.operating_mode ?? null
  );

  readonly isSoloMode = computed(() => this.operatingMode() === 'SOLO');
  readonly isTeamMode = computed(() => this.operatingMode() === 'TEAM');

  readonly workflowMode = computed<BusinessWorkflowMode>(
    () => this.activeBusiness()?.workflow_mode ?? 'FULL'
  );

  readonly isFullMode = computed(() => this.workflowMode() === 'FULL');
  readonly isDigitalOnlyMode = computed(() => this.workflowMode() === 'DIGITAL_ONLY');

  readonly businessDisplayName = computed(() => {
    const status = this.bootstrapStatus();
    if (status === 'loading') return 'Cargando negocio…';
    const biz = this.activeBusiness();
    if (biz?.name) return biz.name;
    return 'Mi Negocio';
  });

  hasPermission(permission: Permission): boolean {
    return this.permissions().includes(permission);
  }

  setBootstrapStatus(status: BootstrapStatus): void {
    this.bootstrapStatus.set(status);
    this.bootstrapStatusSubject.next(status);
  }

  setErrorMessage(msg: string | null): void {
    this.errorMessage.set(msg);
  }

  setAvailableBusinesses(businesses: readonly UserBusiness[]): void {
    this.availableBusinesses.set(businesses);
  }

  setActiveBusiness(business: CurrentBusiness | null): void {
    this.activeBusiness.set(business);
    if (business) {
      this.activeBusinessId.set(business.id);
      this.saveStoredBusinessId(business.id);
    } else {
      this.activeBusinessId.set(null);
      this.saveStoredBusinessId(null);
    }
  }

  clear(): void {
    this.setActiveBusiness(null);
    this.setAvailableBusinesses([]);
    this.setBootstrapStatus('loading');
    this.setErrorMessage(null);
  }

  setActiveBusinessId(id: string | null): void {
    this.activeBusinessId.set(id);
    this.saveStoredBusinessId(id);
  }

  getStoredBusinessId(): string | null {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        return window.sessionStorage.getItem(STORAGE_ACTIVE_BUSINESS_ID);
      }
    } catch {
      // Ignore storage restrictions
    }
    return null;
  }

  private saveStoredBusinessId(id: string | null): void {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        if (id) {
          window.sessionStorage.setItem(STORAGE_ACTIVE_BUSINESS_ID, id);
        } else {
          window.sessionStorage.removeItem(STORAGE_ACTIVE_BUSINESS_ID);
        }
      }
    } catch {
      // Ignore storage restrictions
    }
  }
}
