import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { Router } from '@angular/router';

import { BusinessContextService } from '../../core/business/business-context.service';
import { UserBusiness } from '../../core/business/current-business.model';
import { ConnectivityService } from '../../core/connectivity/connectivity.service';

@Component({
  selector: 'app-business-selector',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business-selector.component.html',
  styleUrl: './business-selector.component.css',
})
export class BusinessSelectorComponent {
  private readonly businessContext = inject(BusinessContextService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly router = inject(Router);

  readonly isOnline = this.connectivity.isOnline;
  readonly availableBusinesses = this.businessContext.availableBusinesses;
  readonly activeBusinessId = this.businessContext.activeBusinessId;
  readonly errorMessage = this.businessContext.errorMessage;

  readonly isSwitchingId = signal<string | null>(null);

  selectBusiness(business: UserBusiness): void {
    if (!this.isOnline()) {
      return;
    }

    this.isSwitchingId.set(business.id);
    this.businessContext.selectBusiness(business.id).subscribe({
      next: () => {
        this.isSwitchingId.set(null);
        void this.router.navigate(['/dashboard']);
      },
      error: () => {
        this.isSwitchingId.set(null);
      },
    });
  }

  createNewBusiness(): void {
    if (!this.isOnline()) {
      return;
    }
    this.businessContext.startOnboarding();
  }

  retryFetch(): void {
    this.businessContext.bootstrap().subscribe();
  }

  formatRole(role: string): string {
    switch (role) {
      case 'OWNER':
        return 'Dueño';
      case 'ADMIN':
        return 'Administrador';
      case 'WORKER':
        return 'Cajero';
      default:
        return role;
    }
  }

  formatMode(mode: string): string {
    return mode === 'SOLO' ? 'Trabajo solo' : 'Tengo equipo';
  }
}
