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
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';

import { NewSalePageComponent } from './new-sale-page.component';
import { SalesRepository } from '../../data-access/sales.repository';
import { InMemorySalesRepository } from '../../data-access/in-memory-sales.repository';

describe('NewSalePageComponent', () => {
  let component: NewSalePageComponent;
  let fixture: ComponentFixture<NewSalePageComponent>;
  let salesRepo: SalesRepository;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NewSalePageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          CheckOutline,
          DollarOutline,
          MobileOutline,
          CreditCardOutline,
          BankOutline,
        ]),
        { provide: SalesRepository, useClass: InMemorySalesRepository },
        {
          provide: NzMessageService,
          useValue: {
            success: () => {},
            error: () => {},
          },
        },
      ],
    }).compileComponents();

    salesRepo = TestBed.inject(SalesRepository);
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
    expect(component.parsedMinorUnits()).toBe(2500);
    expect(component.formattedPreview()).toBe('S/ 25.00');
  });

  it('should update amount when quick chips are clicked', () => {
    component.setQuickAmount(50);
    expect(component.amountInput()).toBe('50.00');
    expect(component.parsedMinorUnits()).toBe(5000);
    expect(component.formattedPreview()).toBe('S/ 50.00');
  });

  it('should submit sale and update repository', async () => {
    const initialSalesCount = salesRepo.getSales()().length;
    component.amountInput.set('25.00');
    component.selectedMethod.set('YAPE');

    await component.submitSale();

    const currentSales = salesRepo.getSales()();
    expect(currentSales.length).toBe(initialSalesCount + 1);
    expect(currentSales[0].amountMinor).toBe(2500);
    expect(currentSales[0].primaryPaymentMethod).toBe('YAPE');
  });
});
