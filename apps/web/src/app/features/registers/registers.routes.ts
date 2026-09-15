import { Routes } from '@angular/router';

export const REGISTERS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/registers-list-page/registers-list-page.component').then(
        (m) => m.RegistersListPageComponent
      ),
  },
];
