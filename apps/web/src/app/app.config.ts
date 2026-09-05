import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { registerLocaleData } from '@angular/common';
import es from '@angular/common/locales/es';

import { provideNzI18n, es_ES } from 'ng-zorro-antd/i18n';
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
  ExclamationCircleOutline,
  CloseCircleOutline,
  CheckOutline,
  ArrowRightOutline,
  ArrowLeftOutline,
  PrinterOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';

import { routes } from './app.routes';
import { businessContextInterceptor } from './core/interceptors/business-context.interceptor';
import { SalesRepository } from './features/sales/data-access/sales.repository';
import { InMemorySalesRepository } from './features/sales/data-access/in-memory-sales.repository';
import { PaymentsRepository } from './features/payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from './features/payments/data-access/in-memory-payments.repository';
import { CashRepository } from './features/cash/data-access/cash.repository';
import { InMemoryCashRepository } from './features/cash/data-access/in-memory-cash.repository';

registerLocaleData(es);

const icons = [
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
  ExclamationCircleOutline,
  CloseCircleOutline,
  CheckOutline,
  ArrowRightOutline,
  ArrowLeftOutline,
  PrinterOutline,
  SyncOutline,
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes, withComponentInputBinding()),
    provideAnimationsAsync(),
    provideHttpClient(withInterceptors([businessContextInterceptor])),
    provideNzI18n(es_ES),
    provideNzIcons(icons),
    { provide: SalesRepository, useClass: InMemorySalesRepository },
    { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
    { provide: CashRepository, useClass: InMemoryCashRepository },
  ],
};
