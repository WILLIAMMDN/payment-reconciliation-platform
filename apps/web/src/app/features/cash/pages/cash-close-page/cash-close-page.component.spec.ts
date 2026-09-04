import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  WalletOutline,
  CheckCircleOutline,
  CloseCircleOutline,
  ExclamationCircleOutline,
  InfoCircleOutline,
  DashboardOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';

import { CashClosePageComponent } from './cash-close-page.component';
import { CashRepository } from '../../data-access/cash.repository';
import { InMemoryCashRepository } from '../../data-access/in-memory-cash.repository';

describe('CashClosePageComponent', () => {
  let component: CashClosePageComponent;
  let fixture: ComponentFixture<CashClosePageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CashClosePageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          WalletOutline,
          CheckCircleOutline,
          CloseCircleOutline,
          ExclamationCircleOutline,
          InfoCircleOutline,
          DashboardOutline,
        ]),
        { provide: CashRepository, useClass: InMemoryCashRepository },
        {
          provide: NzMessageService,
          useValue: {
            success: () => {},
            error: () => {},
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CashClosePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create cash close component', () => {
    expect(component).toBeTruthy();
  });

  it('should render interactive closing form initially', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Cierre de Turno y Arqueo de Caja');
    expect(el.querySelector('#counted-cash-input')).not.toBeNull();
  });

  it('should calculate BALANCED difference when counted equals expected', () => {
    component.setCountedToExpected();
    fixture.detectChanges();

    expect(component.liveDifference().status).toBe('BALANCED');
    expect(component.liveDifference().differenceMinor).toBe(0);
    expect(component.liveDifference().label).toBe('Cuadra');
  });

  it('should calculate DEFICIT difference when counted is less than expected', () => {
    component.setDemoDeficit();
    fixture.detectChanges();

    expect(component.liveDifference().status).toBe('DEFICIT');
    expect(component.liveDifference().differenceMinor).toBeLessThan(0);
    expect(component.liveDifference().label).toBe('Faltante');
  });

  it('should calculate SURPLUS difference when counted is greater than expected', () => {
    component.setDemoSurplus();
    fixture.detectChanges();

    expect(component.liveDifference().status).toBe('SURPLUS');
    expect(component.liveDifference().differenceMinor).toBeGreaterThan(0);
    expect(component.liveDifference().label).toBe('Sobrante');
  });

  it('should transition to Resumen de Cierre on confirm', async () => {
    component.setCountedToExpected();
    await component.confirmCashClose();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Turno de Caja Cerrado Oficialmente');
    expect(el.textContent).toContain('Solo Lectura / Auditado');
    expect(el.textContent).toContain('Medios Digitales Registrados en Turno');
  });
});
