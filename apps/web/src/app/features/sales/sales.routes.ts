import { Routes } from '@angular/router';
import { PRELOAD_PRIMARY_ROUTE } from '../../core/routing/primary-routes-preload.strategy';

export const SALES_ROUTES: Routes = [
  {
    path: '',
    data: PRELOAD_PRIMARY_ROUTE,
    loadComponent: () =>
      import('./pages/sales-list-page/sales-list-page.component').then(
        (m) => m.SalesListPageComponent
      ),
  },
  {
    path: 'new',
    data: PRELOAD_PRIMARY_ROUTE,
    loadComponent: () =>
      import('./pages/new-sale-page/new-sale-page.component').then(
        (m) => m.NewSalePageComponent
      ),
  },
  {
    path: ':saleId',
    loadComponent: () =>
      import('./pages/sale-detail-page/sale-detail-page.component').then(
        (m) => m.SaleDetailPageComponent
      ),
  },
];
