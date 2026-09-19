import { Routes } from '@angular/router';
import { permissionGuard } from './core/guards/permission.guard';
import { authGuard } from './core/guards/auth.guard';
import { PRELOAD_PRIMARY_ROUTE } from './core/routing/primary-routes-preload.strategy';

export const routes: Routes = [
  {
    path: 'login',
    loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  {
    path: 'signup',
    loadComponent: () =>
      import('./features/auth/signup-page/signup-page.component').then(
        (m) => m.SignupPageComponent,
      ),
  },
  {
    path: 'invite/:token',
    loadComponent: () =>
      import('./features/team/pages/invite-acceptance/invite-acceptance.component').then(
        (m) => m.InviteAcceptanceComponent,
      ),
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    loadChildren: () => import('./features/profile/profile.routes').then((m) => m.PROFILE_ROUTES),
  },
  {
    path: '',
    loadComponent: () =>
      import('./layout/shell/shell.component').then((m) => m.ShellComponent),
    canActivate: [authGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'dashboard',
      },
      {
        path: 'dashboard',
        data: PRELOAD_PRIMARY_ROUTE,
        loadChildren: () =>
          import('./features/dashboard/dashboard.routes').then((m) => m.DASHBOARD_ROUTES),
      },
      {
        path: 'sales',
        canActivate: [permissionGuard('view_sale')],
        data: PRELOAD_PRIMARY_ROUTE,
        loadChildren: () => import('./features/sales/sales.routes').then((m) => m.SALES_ROUTES),
      },
      {
        path: 'payments',
        canActivate: [permissionGuard('view_payment')],
        data: PRELOAD_PRIMARY_ROUTE,
        loadChildren: () =>
          import('./features/payments/payments.routes').then((m) => m.PAYMENTS_ROUTES),
      },
      {
        path: 'cash',
        canActivate: [permissionGuard('view_shift')],
        data: PRELOAD_PRIMARY_ROUTE,
        loadChildren: () => import('./features/cash/cash.routes').then((m) => m.CASH_ROUTES),
      },
      {
        path: 'reports',
        canActivate: [permissionGuard('view_financial_audit')],
        loadChildren: () =>
          import('./features/reports/reports.routes').then((m) => m.REPORTS_ROUTES),
      },
      {
        path: 'integrations',
        canActivate: [permissionGuard('view_payment')],
        loadChildren: () =>
          import('./features/integrations/integrations.routes').then(
            (m) => m.INTEGRATIONS_ROUTES,
          ),
      },
      {
        path: 'team',
        canActivate: [permissionGuard('manage_members')],
        loadChildren: () => import('./features/team/team.routes').then((m) => m.TEAM_ROUTES),
      },
      {
        path: 'branches',
        canActivate: [permissionGuard('view_branch')],
        loadChildren: () =>
          import('./features/branches/branches.routes').then((m) => m.BRANCHES_ROUTES),
      },
      {
        path: 'registers',
        canActivate: [permissionGuard('view_register')],
        loadChildren: () =>
          import('./features/registers/registers.routes').then((m) => m.REGISTERS_ROUTES),
      },
      {
        path: 'settings',
        children: [
          {
            path: '',
            pathMatch: 'full',
            canActivate: [permissionGuard('manage_business')],
            loadChildren: () =>
              import('./features/business-settings/business-settings.routes').then(
                (m) => m.BUSINESS_SETTINGS_ROUTES,
              ),
          },
          {
            path: 'identity',
            canActivate: [permissionGuard('manage_business_settings')],
            loadChildren: () =>
              import('./features/business-identity/business-identity.routes').then(
                (m) => m.BUSINESS_IDENTITY_ROUTES,
              ),
          },
          {
            path: 'plan',
            canActivate: [permissionGuard('view_subscription')],
            loadChildren: () =>
              import('./features/subscription/subscription.routes').then(
                (m) => m.SUBSCRIPTION_ROUTES,
              ),
          },
        ],
      },
      {
        path: 'business-identity',
        pathMatch: 'full',
        redirectTo: 'settings/identity',
      },
      {
        path: 'plan',
        pathMatch: 'full',
        redirectTo: 'settings/plan',
      },
    ],
  },
  {
    path: '404',
    loadChildren: () =>
      import('./features/not-found/not-found.routes').then((m) => m.NOT_FOUND_ROUTES),
  },
  {
    path: '**',
    redirectTo: '404',
  },
];
