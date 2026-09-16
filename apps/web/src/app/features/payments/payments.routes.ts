import { Routes } from '@angular/router';
import { PRELOAD_PRIMARY_ROUTE } from '../../core/routing/primary-routes-preload.strategy';
import { permissionGuard, permissionsGuard } from '../../core/guards/permission.guard';

export const PAYMENTS_ROUTES: Routes = [
  {
    path: '',
    data: PRELOAD_PRIMARY_ROUTE,
    loadComponent: () =>
      import('./pages/payments-list-page/payments-list-page.component').then(
        (m) => m.PaymentsListPageComponent,
      ),
  },
  {
    path: 'capture',
    canActivate: [permissionsGuard('create_digital_payment', 'create_payment_evidence')],
    loadComponent: () =>
      import('./pages/payment-capture-page/payment-capture-page.component').then(
        (m) => m.PaymentCapturePageComponent,
      ),
  },
  {
    path: ':paymentId/evidence/:evidenceId/review',
    canActivate: [permissionGuard('review_payment_evidence')],
    loadComponent: () =>
      import('./pages/evidence-review-page/evidence-review-page.component').then(
        (m) => m.EvidenceReviewPageComponent,
      ),
  },
  {
    path: ':paymentId',
    loadComponent: () =>
      import('./pages/payment-detail-page/payment-detail-page.component').then(
        (m) => m.PaymentDetailPageComponent,
      ),
  },
];
