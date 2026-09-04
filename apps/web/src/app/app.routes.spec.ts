import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Location } from '@angular/common';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  DashboardOutline,
  MenuOutline,
  CloseOutline,
  CheckCircleOutline,
  InfoCircleOutline,
} from '@ant-design/icons-angular/icons';

import { routes } from './app.routes';

describe('AppRoutes', () => {
  let router: Router;
  let location: Location;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideAnimationsAsync(),
        provideNzIcons([
          DashboardOutline,
          MenuOutline,
          CloseOutline,
          CheckCircleOutline,
          InfoCircleOutline,
        ]),
      ],
    });

    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
  });

  it('should navigate to /dashboard for root redirect', async () => {
    await router.navigate(['']);
    expect(location.path()).toBe('/dashboard');
  });

  it('should redirect non-existent routes to /404', async () => {
    await router.navigate(['/unrecognized-route']);
    expect(location.path()).toBe('/404');
  });
});
