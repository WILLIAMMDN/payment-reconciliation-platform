import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { APP_CONFIG } from '../config/app-config.token';
import {
  BranchCreate,
  BranchRead,
  RegisterCreate,
  RegisterRead,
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

  createBranch(payload: BranchCreate): Observable<BranchRead> {
    const url = `${this.config.apiBaseUrl}/branches`;
    return this.http.post<BranchRead>(url, payload);
  }

  listRegisters(branchId?: string): Observable<readonly RegisterRead[]> {
    let url = `${this.config.apiBaseUrl}/registers`;
    if (branchId) {
      url += `?branch_id=${branchId}`;
    }
    return this.http.get<readonly RegisterRead[]>(url);
  }

  createRegister(payload: RegisterCreate): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers`;
    return this.http.post<RegisterRead>(url, payload);
  }

  getRegister(registerId: string): Observable<RegisterRead> {
    const url = `${this.config.apiBaseUrl}/registers/${registerId}`;
    return this.http.get<RegisterRead>(url);
  }
}
