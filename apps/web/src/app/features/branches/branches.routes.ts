import { Routes } from '@angular/router';

export const BRANCHES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/branches-list-page/branches-list-page.component').then(
        (m) => m.BranchesListPageComponent
      ),
  },
];
