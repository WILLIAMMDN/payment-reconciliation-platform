import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, of, switchMap } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import {
  BranchCreate,
  BranchRead,
  BranchUpdate,
  RegisterCreate,
  RegisterRead,
  RegisterUpdate,
} from './registers-http.models';

@Injectable({
  providedIn: 'root',
})
export class RegistersApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  listBranches(): Observable<readonly BranchRead[]> {
    const url = `${this.config.apiBaseUrl}/branches`;
    return this.http.get<readonly BranchRead[]>(url);
  }

  getBranch(branchId: string): Observable<BranchRead> {
    const url = `${this.config.apiBaseUrl}/branches/${branchId}`;
    return this.http.get<BranchRead>(url);
  }

  createBranch(payload: BranchCreate): Observable<BranchRead> {
    const url = `${this.config.apiBaseUrl}/branches`;
    return this.http.post<BranchRead>(url, payload);
  }

  updateBranch(branchId: string, payload: BranchUpdate): Observable<BranchRead> {
    const url = `${this.config.apiBaseUrl}/branches/${branchId}`;
    return this.http.patch<BranchRead>(url, payload);
  }

  activateBranch(branchId: string): Observable<BranchRead> {
    const url = `${this.config.apiBaseUrl}/branches/${branchId}/activate`;
    return this.http.post<BranchRead>(url, {});
  }

  deactivateBranch(branchId: string): Observable<BranchRead> {
    const url = `${this.config.apiBaseUrl}/branches/${branchId}/deactivate`;
    return this.http.post<BranchRead>(url, {});
  }

  listRegisters(branchId?: string): Observable<readonly RegisterRead[]> {
    let url = `${this.config.apiBaseUrl}/registers`;
    if (branchId) {
      url += `?branch_id=${branchId}`;
    }
    return this.http.get<readonly RegisterRead[]>(url);
  }

  getRegister(registerId: string): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers/${registerId}`;
    return this.http.get<RegisterRead>(url);
  }

  createRegister(payload: RegisterCreate): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers`;
    return this.http.post<RegisterRead>(url, payload);
  }

  updateRegister(registerId: string, payload: RegisterUpdate): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers/${registerId}`;
    return this.http.patch<RegisterRead>(url, payload);
  }

  activateRegister(registerId: string): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers/${registerId}/activate`;
    return this.http.post<RegisterRead>(url, {});
  }

  deactivateRegister(registerId: string): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers/${registerId}/deactivate`;
    return this.http.post<RegisterRead>(url, {});
  }

  /**
   * Idempotent & retry-safe discovery/provisioning of primary branch and register.
   * If branches exist, reuses the first branch.
   * If registers exist for that branch, reuses the first register.
   * If canProvision is false (e.g. WORKER), it never calls createBranch or createRegister.
   */
  ensureBranchAndRegister(
    canProvision: boolean
  ): Observable<{ readonly branch: BranchRead | null; readonly register: RegisterRead | null }> {
    return this.listBranches().pipe(
      switchMap((branches) => {
        if (branches.length > 0) {
          const branch = branches[0];
          return this.ensureRegisterForBranch(branch, canProvision);
        }
        if (!canProvision) {
          return of({ branch: null, register: null });
        }
        return this.createBranch({ name: 'Sede Principal', address_text: 'Sede Principal' }).pipe(
          switchMap((newBranch) => this.ensureRegisterForBranch(newBranch, canProvision))
        );
      })
    );
  }

  private ensureRegisterForBranch(
    branch: BranchRead,
    canProvision: boolean
  ): Observable<{ readonly branch: BranchRead; readonly register: RegisterRead | null }> {
    return this.listRegisters(branch.id).pipe(
      switchMap((registers) => {
        if (registers.length > 0) {
          return of({ branch, register: registers[0] });
        }
        if (!canProvision) {
          return of({ branch, register: null });
        }
        return this.createRegister({
          branch_id: branch.id,
          name: 'Caja 01',
          code: 'CAJA-01',
        }).pipe(
          map((newRegister) => ({ branch, register: newRegister }))
        );
      })
    );
  }
}
