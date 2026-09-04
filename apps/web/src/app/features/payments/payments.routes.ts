import { Routes } from '@angular/router';

export const PAYMENTS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/payments-list-page/payments-list-page.component').then(
        (m) => m.PaymentsListPageComponent
      ),
  },
];
