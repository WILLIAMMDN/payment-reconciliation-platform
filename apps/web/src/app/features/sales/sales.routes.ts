import { Routes } from '@angular/router';

export const SALES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/sales-list-page/sales-list-page.component').then(
        (m) => m.SalesListPageComponent
      ),
  },
  {
    path: 'new',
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
