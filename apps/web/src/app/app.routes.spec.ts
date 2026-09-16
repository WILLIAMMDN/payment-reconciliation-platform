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
  WifiOutline,
  CloudSyncOutline,
  ReloadOutline,
  FileSearchOutline,
  SearchOutline,
  ExclamationCircleOutline,
  CloseCircleOutline,
  ArrowLeftOutline,
  ArrowRightOutline,
  CameraOutline,
  UserOutline,
} from '@ant-design/icons-angular/icons';
import { of } from 'rxjs';

import { routes } from './app.routes';
import { SalesRepository } from './features/sales/data-access/sales.repository';
import { InMemorySalesRepository } from './features/sales/data-access/in-memory-sales.repository';
import { PaymentsRepository } from './features/payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from './features/payments/data-access/in-memory-payments.repository';
import { CashRepository } from './features/cash/data-access/cash.repository';
import { InMemoryCashRepository } from './features/cash/data-access/in-memory-cash.repository';
import { BusinessContextService } from './core/business/business-context.service';

describe('AppRoutes', () => {
  let router: Router;
  let location: Location;
  let hasPermission: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    hasPermission = vi.fn().mockReturnValue(true);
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
          WifiOutline,
          CloudSyncOutline,
          ReloadOutline,
          FileSearchOutline,
          SearchOutline,
          ExclamationCircleOutline,
          CloseCircleOutline,
          ArrowLeftOutline,
          ArrowRightOutline,
          CameraOutline,
          UserOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
        { provide: CashRepository, useClass: InMemoryCashRepository },
        {
          provide: BusinessContextService,
          useValue: {
            bootstrapStatus: () => 'ready',
            hasPermission,
            getCurrentBusiness: () =>
              of({
                id: '00000000-0000-0000-0000-000000000001',
                name: 'Bodega San José',
                currency: 'PEN',
                timezone: 'America/Lima',
                createdAt: '2026-09-04T01:04:07Z',
                updatedAt: '2026-09-04T01:04:07Z',
              }),
          },
        },
      ],
    });

    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
  });

  it('should navigate to /dashboard for root redirect', async () => {
    await router.navigate(['']);
    expect(location.path()).toBe('/dashboard');
  }, 15000);

  it('should redirect non-existent routes to /404', async () => {
    await router.navigate(['/unrecognized-route']);
    expect(location.path()).toBe('/404');
  });

  it('should resolve /cash/close/:shiftId/discrepancies route', async () => {
    await router.navigate(['/cash/close', 'test-shift-1', 'discrepancies']);
    expect(location.path()).toBe('/cash/close/test-shift-1/discrepancies');
  });

  it('should resolve /cash/reconciliation/:shiftId route', async () => {
    await router.navigate(['/cash/reconciliation', 'test-shift-1']);
    expect(location.path()).toBe('/cash/reconciliation/test-shift-1');
  });

  it('should resolve /profile independently from business permission guards', async () => {
    await router.navigate(['/profile']);
    expect(location.path()).toBe('/profile');
  });

  it('should redirect manual /sales navigation when effective sale access is absent', async () => {
    hasPermission.mockImplementation((permission: string) => permission !== 'view_sale');

    await router.navigate(['/sales']);

    expect(location.path()).toBe('/dashboard');
  });

  it('should redirect manual /cash navigation when effective shift access is absent', async () => {
    hasPermission.mockImplementation((permission: string) => permission !== 'view_shift');

    await router.navigate(['/cash']);

    expect(location.path()).toBe('/dashboard');
  });

  it('should keep /payments and /payments/capture available with digital capabilities', async () => {
    const digitalCapabilities = new Set([
      'view_payment',
      'create_digital_payment',
      'create_payment_evidence',
    ]);
    hasPermission.mockImplementation((permission: string) => digitalCapabilities.has(permission));

    await router.navigate(['/payments']);
    expect(location.path()).toBe('/payments');

    await router.navigate(['/payments/capture']);
    expect(location.path()).toBe('/payments/capture');
  });
});
