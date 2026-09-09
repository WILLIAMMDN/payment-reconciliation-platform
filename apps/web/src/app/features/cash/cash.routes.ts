import { Routes } from '@angular/router';

export const CASH_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/cash-page/cash-page.component').then(
        (m) => m.CashPageComponent
      ),
  },
  {
    path: 'close',
    loadComponent: () =>
      import('./pages/cash-close-page/cash-close-page.component').then(
        (m) => m.CashClosePageComponent
      ),
  },
  {
    path: 'close/:shiftId',
    loadComponent: () =>
      import('./pages/cash-close-page/cash-close-page.component').then(
        (m) => m.CashClosePageComponent
      ),
  },
];
