import { Component } from '@angular/core';
import { NzCardComponent } from 'ng-zorro-antd/card';
import { NzTagComponent } from 'ng-zorro-antd/tag';
import { NzIconDirective } from 'ng-zorro-antd/icon';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [NzCardComponent, NzTagComponent, NzIconDirective],
  templateUrl: './dashboard-page.component.html',
  styleUrl: './dashboard-page.component.css',
})
export class DashboardPageComponent {
  readonly platformChecks = [
    { title: 'Angular 22 Core & Standalone APIs', status: 'Verificado', icon: 'check-circle' },
    { title: 'NG-ZORRO 22 + Design Tokens Centralizados', status: 'Verificado', icon: 'check-circle' },
    { title: 'TypeScript Strict Mode & pnpm Monorepo', status: 'Verificado', icon: 'check-circle' },
    { title: 'Friendly Precision (Light Only v1.1)', status: 'Verificado', icon: 'check-circle' },
  ] as const;
}
