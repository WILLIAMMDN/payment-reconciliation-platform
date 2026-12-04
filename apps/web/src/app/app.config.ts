import { ApplicationConfig, isDevMode, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding, withPreloading } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';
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
  RollbackOutline,
  PlusCircleOutline,
  CameraOutline,
  UploadOutline,
  FileImageOutline,
  FileTextOutline,
  FileSearchOutline,
  UpOutline,
  WifiOutline,
  DisconnectOutline,
  CloudSyncOutline,
  ReloadOutline,
  SearchOutline,
  EyeOutline,
  UnlockOutline,
  LockOutline,
  AuditOutline,
  ReconciliationOutline,
  UnorderedListOutline,
  WarningOutline,
  TeamOutline,
  UserAddOutline,
  MailOutline,
  UserOutline,
  CrownOutline,
  SafetyCertificateOutline,
  ArrowUpOutline,
  ArrowDownOutline,
  PauseCircleOutline,
  PlayCircleOutline,
  CopyOutline,
  SendOutline,
  StopOutline,
  UsergroupDeleteOutline,
  ScanOutline,
  AppstoreOutline,
  BulbOutline,
  EditOutline,
  FullscreenOutline,
  InboxOutline,
  LeftOutline,
  LoadingOutline,
  PictureOutline,
  SafetyOutline,
  SettingOutline,
  ShopOutline,
} from '@ant-design/icons-angular/icons';

import { routes } from './app.routes';
import { PrimaryRoutesPreloadStrategy } from './core/routing/primary-routes-preload.strategy';
import { businessContextInterceptor } from './core/interceptors/business-context.interceptor';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { SalesRepository } from './features/sales/data-access/sales.repository';
import { HttpSalesRepository } from './features/sales/data-access/http-sales.repository';
import { PaymentsRepository } from './features/payments/data-access/payments.repository';
import { HttpPaymentsRepository } from './features/payments/data-access/http-payments.repository';
import { CaptureQueueRepository } from './features/payments/data-access/capture-queue.repository';
import { IndexedDbCaptureQueueRepository } from './features/payments/data-access/indexeddb-capture-queue.repository';
import {
  CaptureRemoteAdapter,
  HttpCaptureRemoteAdapter,
} from './features/payments/data-access/capture-remote-adapter';
import { CashRepository } from './features/cash/data-access/cash.repository';
import { HttpCashRepository } from './features/cash/data-access/http-cash.repository';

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
  RollbackOutline,
  PlusCircleOutline,
  CameraOutline,
  UploadOutline,
  FileImageOutline,
  FileTextOutline,
  FileSearchOutline,
  UpOutline,
  WifiOutline,
  DisconnectOutline,
  CloudSyncOutline,
  ReloadOutline,
  SearchOutline,
  EyeOutline,
  UnlockOutline,
  LockOutline,
  AuditOutline,
  ReconciliationOutline,
  UnorderedListOutline,
  WarningOutline,
  TeamOutline,
  UserAddOutline,
  MailOutline,
  UserOutline,
  CrownOutline,
  SafetyCertificateOutline,
  ArrowUpOutline,
  ArrowDownOutline,
  PauseCircleOutline,
  PlayCircleOutline,
  CopyOutline,
  SendOutline,
  StopOutline,
  UsergroupDeleteOutline,
  ScanOutline,
  AppstoreOutline,
  BulbOutline,
  EditOutline,
  FullscreenOutline,
  InboxOutline,
  LeftOutline,
  LoadingOutline,
  PictureOutline,
  SafetyOutline,
  SettingOutline,
  ShopOutline,
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // Fetch the chunks an operator almost always opens next (Dashboard,
      // Ventas/Nueva venta, Pagos, Caja) once the app is stable and idle.
      withPreloading(PrimaryRoutesPreloadStrategy),
    ),
    provideAnimationsAsync(),
    provideHttpClient(withInterceptors([authInterceptor, businessContextInterceptor])),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      // Start downloading the full hashed application shell/chunk cache as soon
      // as production boots. Waiting for app stability made first-login cache
      // warming lag by up to 30 seconds on slower/cold backends.
      registrationStrategy: 'registerImmediately',
    }),
    provideNzI18n(es_ES),
    provideNzIcons(icons),
    { provide: SalesRepository, useClass: HttpSalesRepository },
    { provide: PaymentsRepository, useClass: HttpPaymentsRepository },
    { provide: CashRepository, useClass: HttpCashRepository },
    { provide: CaptureQueueRepository, useClass: IndexedDbCaptureQueueRepository },
    { provide: CaptureRemoteAdapter, useClass: HttpCaptureRemoteAdapter },
  ],
};
