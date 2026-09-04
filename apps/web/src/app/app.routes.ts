import { Routes } from '@angular/router';
import { ShellComponent } from './layout/shell/shell.component';

export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'dashboard',
      },
      {
        path: 'dashboard',
        loadChildren: () =>
          import('./features/dashboard/dashboard.routes').then(
            (m) => m.DASHBOARD_ROUTES
          ),
      },
    ],
  },
  {
    path: '404',
    loadChildren: () =>
      import('./features/not-found/not-found.routes').then(
        (m) => m.NOT_FOUND_ROUTES
      ),
  },
  {
    path: '**',
    redirectTo: '404',
  },
];
