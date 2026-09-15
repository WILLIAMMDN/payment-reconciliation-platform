import { Routes } from '@angular/router';

/**
 * Integration point for the orchestrator: lazy-load under a protected path, e.g.
 *
 *   {
 *     path: 'business-identity',
 *     canActivate: [permissionGuard('manage_business_settings')],
 *     loadChildren: () =>
 *       import('./features/business-identity/business-identity.routes').then(
 *         (m) => m.BUSINESS_IDENTITY_ROUTES
 *       ),
 *   }
 *
 * The route is intentionally guarded by `manage_business_settings` (not
 * `manage_members`): a WORKER should never see this settings screen, even
 * though the underlying GET /api/v1/business-branding is readable by any
 * active role for future receipt/report rendering.
 */
export const BUSINESS_IDENTITY_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/business-identity-page/business-identity-page.component').then(
        (m) => m.BusinessIdentityPageComponent
      ),
  },
];
