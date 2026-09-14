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
  PlusCircleOutline,
  PlusOutline,
  RollbackOutline,
  CloseOutline,
  SyncOutline,
  CheckOutline,
  InfoCircleOutline,
  UnlockOutline,
  WarningOutline,
} from '@ant-design/icons-angular/icons';
import { NzMessageService } from 'ng-zorro-antd/message';
import { of } from 'rxjs';

import { CashPageComponent } from './cash-page.component';
import { CashRepository } from '../../data-access/cash.repository';
import { InMemoryCashRepository } from '../../data-access/in-memory-cash.repository';
import { ShiftContextService } from '../../../../core/shifts/shift-context.service';
import { ShiftsApiService } from '../../../../core/shifts/shifts-api.service';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../../core/config/app-config.token';
import { CashMovement } from '../../domain/cash.model';

describe('CashPageComponent', () => {
  let component: CashPageComponent;
  let fixture: ComponentFixture<CashPageComponent>;
  let cashRepo: CashRepository;
  let shiftContext: ShiftContextService;

  const configureTestBedWithRole = async (role: 'OWNER' | 'ADMIN' | 'WORKER') => {
    await TestBed.resetTestingModule();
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
          PlusCircleOutline,
          PlusOutline,
          RollbackOutline,
          CloseOutline,
          SyncOutline,
          CheckOutline,
          InfoCircleOutline,
          UnlockOutline,
          WarningOutline,
        ]),
        { provide: CashRepository, useClass: InMemoryCashRepository },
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
          provide: APP_CONFIG,
          useValue: {
            ...DEFAULT_APP_CONFIG,
            devContext: {
              ...DEFAULT_APP_CONFIG.devContext,
              role,
            },
          },
        },
        {
          provide: NzMessageService,
          useValue: {
            success: () => {},
            warning: () => {},
            error: () => {},
          },
        },
      ],
    }).compileComponents();

    shiftContext = TestBed.inject(ShiftContextService);
    cashRepo = TestBed.inject(CashRepository);
    fixture = TestBed.createComponent(CashPageComponent);
    component = fixture.componentInstance;
  };

  beforeEach(async () => {
    await configureTestBedWithRole('OWNER');
    // Mock open shift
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

  it('should show warning banner when shift is not open', () => {
    shiftContext.currentShift.set(null);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Abrir caja primero');
  });

  it('should open and submit movement form', async () => {
    const initialCount = component.movements().length;
    component.openMovementForm();
    expect(component.showMovementForm()).toBe(true);

    component.movementType.set('PAYOUT');
    component.movementAmount.set('35.50');
    component.movementReason.set('Pago de flete urgente');

    await component.submitMovement(false);

    expect(component.showMovementForm()).toBe(false);
    expect(component.movements().length).toBe(initialCount + 1);
    expect(component.movements()[0].amountMinor).toBe(3550);
    expect(component.movements()[0].type).toBe('PAYOUT');
  });

  it('should allow OWNER to reverse a movement but hide reversal for WORKER', async () => {
    // With role OWNER: canReverse is true
    expect(component.canReverse()).toBe(true);

    // Create a movement to test reversibility
    const mov: CashMovement = {
      id: 'mov-test-1',
      type: 'PAYOUT',
      amount: '20.00',
      amountString: '20.00',
      amountMinor: 2000,
      currency: 'PEN',
      description: 'Gastos de limpieza',
      createdAt: new Date().toISOString(),
    };
    expect(component.isMovementReversible(mov)).toBe(true);

    // Reconfigure with WORKER role
    await configureTestBedWithRole('WORKER');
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
    fixture.detectChanges();

    expect(component.canReverse()).toBe(false);
    expect(component.isMovementReversible(mov)).toBe(false);
  });

  it('should submit reversal and record compensation movement', async () => {
    // Create target movement
    await cashRepo.createMovement('CASH_DROP', '50.00', 'Envio a caja fuerte');
    const target = component.movements()[0];

    component.openReversalForm(target);
    expect(component.showReversalForm()).toBe(true);
    expect(component.targetMovement()).toEqual(target);

    component.reversalReason.set('Error en monto');
    await component.submitReversal(false);

    expect(component.showReversalForm()).toBe(false);
    const latest = component.movements()[0];
    expect(latest.type).toBe('REVERSAL');
    expect(latest.reverses_cash_movement_id).toBe(target.id);
    // Target movement is now no longer reversible
    expect(component.isMovementReversible(target)).toBe(false);
  });

  it('should display provision button when noRegisterAssigned is true and canProvision is true', () => {
    shiftContext.noRegisterAssigned.set(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const btnProvision = el.querySelector('[data-testid="btn-provision-register"]');
    expect(btnProvision).not.toBeNull();
    expect(btnProvision?.textContent).toContain('Configurar sede y caja operativa');

    const initSpy = vi.spyOn(shiftContext, 'refreshShiftForBusiness').mockReturnValue(of(null));
    component.provisionBranchAndRegister();
    expect(initSpy).toHaveBeenCalledWith(
      DEFAULT_APP_CONFIG.devContext.defaultBusinessId,
      true
    );
  });

  it('should render mobile movements flat list with reversible actions and neutral reversal copy', async () => {
    await cashRepo.createMovement('CASH_IN', '100.00', 'Aporte inicial');
    const target = component.movements()[0];
    component.openReversalForm(target);
    component.reversalReason.set('Error en monto');
    await component.submitReversal(false);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const mobileList = el.querySelector('[data-testid="mobile-movements-list"]');
    expect(mobileList).not.toBeNull();

    const rows = mobileList?.querySelectorAll('.mobile-movement-row');
    expect(rows?.length).toBeGreaterThan(0);

    const rowsArray = Array.from(rows || []);
    const originalRow = rowsArray.find((r) => r.textContent?.includes('Aporte inicial'));
    const reversalRow = rowsArray.find((r) => r.textContent?.includes('Revierte un movimiento anterior'));

    expect(originalRow).toBeDefined();
    expect(reversalRow).toBeDefined();

    // Ensure neutral copy without technical UUID slice
    expect(reversalRow?.textContent).toContain('Revierte un movimiento anterior');
    expect(reversalRow?.textContent).not.toContain(target.id.slice(0, 8));
    expect(reversalRow?.textContent).not.toContain('#');
  });
});
