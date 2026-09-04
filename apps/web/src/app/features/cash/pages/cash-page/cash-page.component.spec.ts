import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  DollarOutline,
  MobileOutline,
  BankOutline,
  CreditCardOutline,
  WalletOutline,
  CheckCircleOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
} from '@ant-design/icons-angular/icons';

import { CashPageComponent } from './cash-page.component';
import { CashRepository } from '../../data-access/cash.repository';
import { InMemoryCashRepository } from '../../data-access/in-memory-cash.repository';

describe('CashPageComponent', () => {
  let component: CashPageComponent;
  let fixture: ComponentFixture<CashPageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CashPageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          DollarOutline,
          MobileOutline,
          BankOutline,
          CreditCardOutline,
          WalletOutline,
          CheckCircleOutline,
          CloseCircleOutline,
          ExclamationCircleOutline,
        ]),
        { provide: CashRepository, useClass: InMemoryCashRepository },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CashPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create cash page component', () => {
    expect(component).toBeTruthy();
  });

  it('should render physical cash and digital payments sections separately', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Efectivo en Gaveta Física');
    expect(el.textContent).toContain('Pagos Digitales Registrados');
  });

  it('should show formula metrics for physical cash', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Caja inicial');
    expect(el.textContent).toContain('Ventas en efectivo');
    expect(el.textContent).toContain('Efectivo esperado');
  });
});
