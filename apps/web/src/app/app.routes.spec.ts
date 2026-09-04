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
  ShoppingCartOutline,
  CreditCardOutline,
  WalletOutline,
  BarChartOutline,
  PlusOutline,
  DollarOutline,
  MobileOutline,
  BankOutline,
  ClockCircleOutline,
} from '@ant-design/icons-angular/icons';

import { routes } from './app.routes';
import { SalesRepository } from './features/sales/data-access/sales.repository';
import { InMemorySalesRepository } from './features/sales/data-access/in-memory-sales.repository';
import { PaymentsRepository } from './features/payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from './features/payments/data-access/in-memory-payments.repository';
import { CashRepository } from './features/cash/data-access/cash.repository';
import { InMemoryCashRepository } from './features/cash/data-access/in-memory-cash.repository';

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
          ShoppingCartOutline,
          CreditCardOutline,
          WalletOutline,
          BarChartOutline,
          PlusOutline,
          DollarOutline,
          MobileOutline,
          BankOutline,
          ClockCircleOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
        { provide: CashRepository, useClass: InMemoryCashRepository },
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
