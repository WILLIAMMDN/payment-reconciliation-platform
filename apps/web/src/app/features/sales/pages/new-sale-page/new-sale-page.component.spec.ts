import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  CheckOutline,
  DollarOutline,
  MobileOutline,
  CreditCardOutline,
  BankOutline,
  ExclamationCircleOutline,
  CloseCircleOutline,
  SyncOutline,
  WalletOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { of } from 'rxjs';

import { NewSalePageComponent } from './new-sale-page.component';
import { SalesRepository } from '../../data-access/sales.repository';
import { InMemorySalesRepository } from '../../data-access/in-memory-sales.repository';
import { PaymentsRepository } from '../../../payments/data-access/payments.repository';
import { InMemoryPaymentsRepository } from '../../../payments/data-access/in-memory-payments.repository';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ShiftsApiService } from '../../../../core/shifts/shifts-api.service';

describe('NewSalePageComponent', () => {
  let component: NewSalePageComponent;
  let fixture: ComponentFixture<NewSalePageComponent>;
  let salesRepo: SalesRepository;
  let paymentsRepo: PaymentsRepository;
  let shiftContext: ShiftContextService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NewSalePageComponent],
      providers: [
        provideRouter([{ path: 'sales', component: NewSalePageComponent }]),
        provideNzIcons([
          ArrowLeftOutline,
          CheckOutline,
          DollarOutline,
          MobileOutline,
          CreditCardOutline,
          BankOutline,
          ExclamationCircleOutline,
          CloseCircleOutline,
          SyncOutline,
          WalletOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        { provide: PaymentsRepository, useClass: InMemoryPaymentsRepository },
        {
          provide: ShiftsApiService,
          useValue: {
            getCurrentShift: () =>
              of({
                id: 'shift-123',
                business_id: 'biz-1',
                register_id: 'reg-1',
                opened_by_user_id: 'user-1',
                opened_at: new Date().toISOString(),
                closed_by_user_id: null,
                closed_at: null,
                opening_cash: '150.00',
                currency: 'PEN',
                status: 'OPEN',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              }),
            openShift: () => of(null),
          },
        },
        {
          provide: NzMessageService,
          useValue: {
            success: () => {},
            error: () => {},
            warning: () => {},
          },
        },
      ],
    }).compileComponents();

    salesRepo = TestBed.inject(SalesRepository);
    paymentsRepo = TestBed.inject(PaymentsRepository);
    shiftContext = TestBed.inject(ShiftContextService);

    // Initialize with open shift by default
    shiftContext.currentShift.set({
      id: 'shift-123',
      business_id: 'biz-1',
      register_id: 'reg-1',
      opened_by_user_id: 'user-1',
      opened_at: new Date().toISOString(),
      closed_by_user_id: null,
      closed_at: null,
      opening_cash: '150.00',
      currency: 'PEN',
      status: 'OPEN',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    fixture = TestBed.createComponent(NewSalePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create new sale page component', () => {
    expect(component).toBeTruthy();
  });

  it('should default to S/ 25.00 and YAPE as requested in scenario', () => {
    expect(component.amountInput()).toBe('25.00');
    expect(component.selectedMethod()).toBe('YAPE');
    expect(component.normalizedAmount()).toBe('25.00');
    expect(component.isValidAmount()).toBe(true);
    expect(component.formattedPreview()).toBe('S/ 25.00');
  });

  it('should show shift warning when shift is not open', () => {
    shiftContext.currentShift.set(null);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Abrir caja primero');
    expect(component.isShiftOpen()).toBe(false);
  });

  it('should update amount when quick chips are clicked', () => {
    component.setQuickAmount(50);
    expect(component.amountInput()).toBe('50.00');
    expect(component.normalizedAmount()).toBe('50.00');
    expect(component.formattedPreview()).toBe('S/ 50.00');
  });

  it('should submit sale and update repository with RECORDED status', async () => {
    const initialSalesCount = salesRepo.getSales()().length;
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();

    const currentSales = salesRepo.getSales()();
    expect(currentSales.length).toBe(initialSalesCount + 1);
    expect(currentSales[0].totalAmount).toBe('25.00');
    expect(currentSales[0].primaryPaymentMethod).toBe('YAPE');
    expect(currentSales[0].status).toBe('RECORDED');
  });

  it('should execute cash payment when method is CASH', async () => {
    component.amountInput.set('40.00');
    component.selectedMethod.set('CASH');

    const paymentSpy = vi.spyOn(paymentsRepo, 'recordCashPayment');

    await component.submitSale();

    expect(paymentSpy).toHaveBeenCalled();
    const callArgs = paymentSpy.mock.calls[0];
    // recordCashPayment(saleId, saleNumber, amount, currency, idempotencyKey)
    expect(typeof callArgs[0]).toBe('string');
    expect(typeof callArgs[1]).toBe('string');
    expect(callArgs[2]).toBe('40.00');
    expect(callArgs[3]).toBe('PEN');
  });

  it('should maintain idempotency key on retry', async () => {
    const tracker = component['saleIdempotency'];
    const initialKey = tracker.getOrCreateKey();

    // Simulating retry
    const retryKey = tracker.getKeyForRetry();
    expect(retryKey).toBe(initialKey);

    // Refreshing gives a new key
    const newKey = tracker.refreshKey();
    expect(newKey).not.toBe(initialKey);
  });

  it('should retry cash payment reusing idempotency key without creating a second sale (A6)', async () => {
    component.amountInput.set('50.00');
    component.selectedMethod.set('CASH');

    let saleCount = 0;
    const originalCreateSale = salesRepo.createSale.bind(salesRepo);
    vi.spyOn(salesRepo, 'createSale').mockImplementation(async (dto, key) => {
      saleCount++;
      return originalCreateSale(dto, key);
    });

    let paymentAttempt = 0;
    const capturedKeys: string[] = [];
    vi.spyOn(paymentsRepo, 'recordCashPayment').mockImplementation(
      async (saleId, saleNumber, amount, currency, key) => {
        paymentAttempt++;
        if (key) capturedKeys.push(key);
        if (paymentAttempt === 1) {
          throw new Error('Network error / timeout');
        }
        return {
          id: 'pay-mock-retry',
          saleId,
          saleNumber,
          amount,
          amountString: amount,
          currency,
          method: 'CASH',
          status: 'RECORDED',
          createdAt: new Date().toISOString(),
        };
      }
    );

    // Initial submission: Sale succeeds, first Payment fails
    await component.submitSale();

    expect(saleCount).toBe(1);
    expect(paymentAttempt).toBe(1);
    expect(component.saleState()).toBe('success');
    expect(component.paymentState()).toBe('error');
    expect(component.paymentErrorMessage()).toBe('Network error / timeout');
    expect(component.createdSaleContext()).not.toBeNull();

    // User clicks retry payment
    await component.retryPayment();

    expect(saleCount).toBe(1); // NO second sale created
    expect(paymentAttempt).toBe(2); // Payment called twice
    expect(component.paymentState()).toBe('success');
    expect(capturedKeys.length).toBe(2);
    expect(capturedKeys[0]).toBe(capturedKeys[1]); // Idempotency key attempt 1 == attempt 2
  });
});
