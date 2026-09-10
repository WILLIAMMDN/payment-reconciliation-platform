import { Injectable, computed, signal } from '@angular/core';
import { CreateSaleDto, Sale } from '../../features/sales/domain/sale.model';
import {
  Payment,
  PaymentMethod,
  PaymentStatus,
} from '../../features/payments/domain/payment.model';
import {
  CashClose,
  CashCloseInput,
  CashMovement,
  CashPosition,
} from '../../features/cash/domain/cash.model';
import {
  addMinorUnits,
  calculateCashDifference,
  parseExactMoneyToBigInt,
  subtractMinorUnits,
} from '../../shared/domain/money';

@Injectable({
  providedIn: 'root',
})
export class InMemorySessionStore {
  // Opening drawer cash for shift: S/ 150.00 (15000 minor units)
  readonly initialCashMinor = signal<number>(15000);

  // Seed sales for realistic shift activity
  readonly sales = signal<readonly Sale[]>([
    {
      id: 'sale-1001',
      saleNumber: 'VTA-1001',
      amountMinor: 4000, // S/ 40.00
      totalAmount: '40.00',
      currency: 'PEN',
      primaryPaymentMethod: 'CASH',
      paymentIds: ['pay-1001'],
      cashierName: 'Cajero Principal',
      status: 'RECORDED',
      createdAt: new Date(Date.now() - 3600000 * 2.5).toISOString(),
      customerNote: 'Consumo salón',
    },
    {
      id: 'sale-1002',
      saleNumber: 'VTA-1002',
      amountMinor: 3500, // S/ 35.00
      totalAmount: '35.00',
      currency: 'PEN',
      primaryPaymentMethod: 'YAPE',
      paymentIds: ['pay-1002'],
      cashierName: 'Cajero Principal',
      status: 'RECORDED',
      createdAt: new Date(Date.now() - 3600000 * 1.8).toISOString(),
      customerNote: 'Delivery',
    },
    {
      id: 'sale-1003',
      saleNumber: 'VTA-1003',
      amountMinor: 2000, // S/ 20.00
      totalAmount: '20.00',
      currency: 'PEN',
      primaryPaymentMethod: 'PLIN',
      paymentIds: ['pay-1003'],
      cashierName: 'Cajero Principal',
      status: 'RECORDED',
      createdAt: new Date(Date.now() - 3600000 * 0.9).toISOString(),
      customerNote: 'Para llevar',
    },
  ]);

  // Seed payments corresponding to the sales
  // INVARIANT: Unconfirmed manual payments are REGISTERED or PENDING. Never CONFIRMED!
  readonly payments = signal<readonly Payment[]>([
    {
      id: 'pay-1001',
      saleId: 'sale-1001',
      saleNumber: 'VTA-1001',
      amount: '40.00',
      amountString: '40.00',
      amountMinor: 4000,
      currency: 'PEN',
      method: 'CASH',
      status: 'REGISTERED',
      createdAt: new Date(Date.now() - 3600000 * 2.5).toISOString(),
      reference: 'Efectivo recibido en caja',
    },
    {
      id: 'pay-1002',
      saleId: 'sale-1002',
      saleNumber: 'VTA-1002',
      amount: '35.00',
      amountString: '35.00',
      amountMinor: 3500,
      currency: 'PEN',
      method: 'YAPE',
      status: 'REGISTERED',
      createdAt: new Date(Date.now() - 3600000 * 1.8).toISOString(),
      reference: 'Operación #847291',
    },
    {
      id: 'pay-1003',
      saleId: 'sale-1003',
      saleNumber: 'VTA-1003',
      amount: '20.00',
      amountString: '20.00',
      amountMinor: 2000,
      currency: 'PEN',
      method: 'PLIN',
      status: 'REGISTERED',
      createdAt: new Date(Date.now() - 3600000 * 0.9).toISOString(),
      reference: 'Operación #592014',
    },
  ]);

  // Physical cash movements in drawer
  readonly cashMovements = signal<readonly CashMovement[]>([
    {
      id: 'mov-1',
      type: 'INITIAL',
      amount: '150.00',
      amountString: '150.00',
      amountMinor: 15000,
      currency: 'PEN',
      description: 'Apertura de caja de turno',
      createdAt: new Date(Date.now() - 3600000 * 3).toISOString(),
    },
    {
      id: 'mov-2',
      type: 'SALE',
      amount: '40.00',
      amountString: '40.00',
      amountMinor: 4000,
      currency: 'PEN',
      description: 'Venta en efectivo #VTA-1001',
      createdAt: new Date(Date.now() - 3600000 * 2.5).toISOString(),
    },
  ]);

  // Active close state (null while drawer is open)
  readonly activeClose = signal<CashClose | null>(null);

  // Derived financial computations
  readonly totalSalesCount = computed(() => this.sales().length);

  readonly totalSalesAmountMinor = computed(() =>
    this.sales().reduce((acc, s) => addMinorUnits(acc, s.amountMinor ?? 0), 0)
  );

  readonly cashSalesMinor = computed(() =>
    this.payments()
      .filter((p) => p.method === 'CASH')
      .reduce((acc, p) => addMinorUnits(acc, p.amountMinor ?? 0), 0)
  );

  readonly cashInflowsMinor = computed(() => {
    const reversedIds = new Set(
      this.cashMovements()
        .filter((m) => m.type === 'REVERSAL' && m.reverses_cash_movement_id)
        .map((m) => m.reverses_cash_movement_id!)
    );
    let total = 0;
    for (const m of this.cashMovements()) {
      if (m.type === 'INFLOW' || m.type === 'CASH_IN') {
        if (!reversedIds.has(m.id)) {
          total = addMinorUnits(total, m.amountMinor ?? 0);
        }
      }
    }
    return total;
  });

  readonly cashOutflowsMinor = computed(() => {
    const reversedIds = new Set(
      this.cashMovements()
        .filter((m) => m.type === 'REVERSAL' && m.reverses_cash_movement_id)
        .map((m) => m.reverses_cash_movement_id!)
    );
    let total = 0;
    for (const m of this.cashMovements()) {
      if (m.type === 'OUTFLOW' || m.type === 'PAYOUT' || m.type === 'CASH_DROP') {
        if (!reversedIds.has(m.id)) {
          total = addMinorUnits(total, m.amountMinor ?? 0);
        }
      }
    }
    return total;
  });

  // Expected cash in drawer = initialCash + cashSales + cashInflows - cashOutflows
  readonly expectedCashMinor = computed(() =>
    subtractMinorUnits(
      addMinorUnits(
        this.initialCashMinor(),
        this.cashSalesMinor(),
        this.cashInflowsMinor()
      ),
      this.cashOutflowsMinor()
    )
  );

  // Digital totals broken down strictly by method
  readonly digitalTotals = computed<Record<PaymentMethod, number>>(() => {
    const totals: Record<PaymentMethod, number> = {
      CASH: 0,
      YAPE: 0,
      PLIN: 0,
      BANK_TRANSFER: 0,
      CARD: 0,
    };

    for (const payment of this.payments()) {
      if (payment.method !== 'CASH') {
        totals[payment.method] = addMinorUnits(
          totals[payment.method],
          payment.amountMinor ?? 0
        );
      }
    }

    return totals;
  });

  // Total digital payments registered
  readonly totalDigitalMinor = computed(() => {
    const totals = this.digitalTotals();
    return addMinorUnits(
      totals.YAPE,
      totals.PLIN,
      totals.BANK_TRANSFER,
      totals.CARD
    );
  });

  // Total collected (cash sales + digital payments)
  readonly totalCollectedMinor = computed(() =>
    addMinorUnits(this.cashSalesMinor(), this.totalDigitalMinor())
  );

  // Consolidated CashPosition signal
  readonly cashPosition = computed<CashPosition>(() => ({
    initialCashMinor: this.initialCashMinor(),
    cashSalesMinor: this.cashSalesMinor(),
    cashInflowsMinor: this.cashInflowsMinor(),
    cashOutflowsMinor: this.cashOutflowsMinor(),
    expectedCashMinor: this.expectedCashMinor(),
    digitalTotals: this.digitalTotals(),
    totalDigitalMinor: this.totalDigitalMinor(),
  }));

  /**
   * Register a new sale and its corresponding payment (MOCK ONLY).
   * Confined to InMemorySessionStore for testing/mock purposes until FIN-002 backend exists.
   */
  async createSale(dto: CreateSaleDto): Promise<Sale> {
    const totalAmount = dto.totalAmount || (dto.amountMinor ? (dto.amountMinor / 100).toFixed(2) : '0.00');
    const amountMinor = dto.amountMinor ?? (dto.totalAmount ? Number(parseExactMoneyToBigInt(dto.totalAmount)) : 0);
    if (amountMinor <= 0) {
      throw new Error('El monto de la venta debe ser mayor a cero.');
    }

    const nextIndex = this.sales().length + 1001;
    const saleNumber = `VTA-${nextIndex}`;
    const timestamp = new Date().toISOString();
    const saleId = `sale-${Date.now()}`;
    const paymentId = `pay-${Date.now()}`;

    // INVARIANT: Manual payments are marked as REGISTERED, NEVER CONFIRMED.
    const status: PaymentStatus = 'REGISTERED';

    const newPayment: Payment = {
      id: paymentId,
      saleId,
      saleNumber,
      amount: totalAmount,
      amountString: totalAmount,
      amountMinor,
      currency: 'PEN',
      method: dto.paymentMethod,
      status,
      createdAt: timestamp,
      reference: dto.reference || (dto.paymentMethod === 'CASH' ? 'Efectivo en caja' : undefined),
      note: dto.customerNote,
    };

    const newSale: Sale = {
      id: saleId,
      saleNumber,
      amountMinor,
      totalAmount,
      currency: 'PEN',
      primaryPaymentMethod: dto.paymentMethod,
      paymentIds: [paymentId],
      cashierName: dto.cashierName || 'Cajero Principal',
      status: 'RECORDED',
      createdAt: timestamp,
      customerNote: dto.customerNote,
    };

    // If payment method is cash, record movement in physical drawer
    if (dto.paymentMethod === 'CASH') {
      const movement: CashMovement = {
        id: `mov-${Date.now()}`,
        type: 'SALE',
        amount: totalAmount,
        amountString: totalAmount,
        amountMinor,
        currency: 'PEN',
        description: `Venta en efectivo #${saleNumber}`,
        createdAt: timestamp,
      };
      this.cashMovements.update((prev) => [movement, ...prev]);
    }

    // Prepend to maintain reverse chronological order
    this.payments.update((prev) => [newPayment, ...prev]);
    this.sales.update((prev) => [newSale, ...prev]);

    return newSale;
  }

  /**
   * Perform cash close with counted physical cash.
   * Calculates difference and freezes close summary.
   */
  async performCashClose(input: CashCloseInput): Promise<CashClose> {
    if (this.activeClose()) {
      throw new Error('El cierre de caja ya ha sido realizado y no puede modificarse.');
    }

    const expected = this.expectedCashMinor();
    const counted = input.countedCashMinor;
    const diff = calculateCashDifference(counted, expected);

    const closeRecord: CashClose = {
      id: `close-${Date.now()}`,
      closedAt: new Date().toISOString(),
      cashierName: input.cashierName || 'Cajero Principal',
      initialCashMinor: this.initialCashMinor(),
      cashSalesMinor: this.cashSalesMinor(),
      cashInflowsMinor: this.cashInflowsMinor(),
      cashOutflowsMinor: this.cashOutflowsMinor(),
      expectedCashMinor: expected,
      countedCashMinor: counted,
      differenceMinor: diff.differenceMinor,
      differenceStatus: diff.status,
      digitalTotals: { ...this.digitalTotals() },
      totalDigitalMinor: this.totalDigitalMinor(),
      totalSalesCount: this.totalSalesCount(),
      totalSalesAmountMinor: this.totalSalesAmountMinor(),
      notes: input.notes,
    };

    this.activeClose.set(closeRecord);
    return closeRecord;
  }

  /**
   * Reset all tenant-scoped sales, payments, movements and closes when switching business.
   * INVARIANT: No financial data leaks across business boundaries.
   */
  clearTenantData(): void {
    this.sales.set([]);
    this.payments.set([]);
    this.cashMovements.set([]);
    this.activeClose.set(null);
    this.initialCashMinor.set(15000);
  }
}

