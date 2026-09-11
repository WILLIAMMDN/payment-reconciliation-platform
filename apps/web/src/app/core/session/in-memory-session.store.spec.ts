import { describe, it, expect, beforeEach } from 'vitest';
import { InMemorySessionStore } from './in-memory-session.store';

describe('InMemorySessionStore', () => {
  let store: InMemorySessionStore;

  beforeEach(() => {
    store = new InMemorySessionStore();
  });

  // 1. registrar venta actualiza total de ventas
  it('1. registrar venta actualiza total de ventas', async () => {
    const initialCount = store.totalSalesCount();
    const initialTotal = store.totalSalesAmountMinor();

    await store.createSale({
      amountMinor: 2500, // S/ 25.00
      paymentMethod: 'YAPE',
      customerNote: 'Test sale',
    });

    expect(store.totalSalesCount()).toBe(initialCount + 1);
    expect(store.totalSalesAmountMinor()).toBe(initialTotal + 2500);
  });

  // 2. registrar Yape actualiza digital, no efectivo
  it('2. registrar Yape actualiza digital, no efectivo', async () => {
    const initialExpectedCash = store.expectedCashMinor();
    const initialDigital = store.totalDigitalMinor();
    const initialYape = store.digitalTotals().YAPE;

    await store.createSale({
      amountMinor: 2500, // S/ 25.00 Yape
      paymentMethod: 'YAPE',
    });

    // Digital total and Yape total must increase by 2500
    expect(store.totalDigitalMinor()).toBe(initialDigital + 2500);
    expect(store.digitalTotals().YAPE).toBe(initialYape + 2500);

    // Expected physical cash in drawer MUST NOT CHANGE
    expect(store.expectedCashMinor()).toBe(initialExpectedCash);
  });

  // 3. registrar efectivo actualiza efectivo esperado
  it('3. registrar efectivo actualiza efectivo esperado', async () => {
    const initialExpectedCash = store.expectedCashMinor();
    const initialCashSales = store.cashSalesMinor();
    const initialDigital = store.totalDigitalMinor();

    await store.createSale({
      amountMinor: 3000, // S/ 30.00 Efectivo
      paymentMethod: 'CASH',
    });

    // Physical cash expected and cash sales MUST increase
    expect(store.cashSalesMinor()).toBe(initialCashSales + 3000);
    expect(store.expectedCashMinor()).toBe(initialExpectedCash + 3000);

    // Digital total must NOT change
    expect(store.totalDigitalMinor()).toBe(initialDigital);
  });

  // 4. cierre calcula diferencia correctamente (cuadra)
  it('4. cierre calcula diferencia correctamente cuando cuadra', async () => {
    const expected = store.expectedCashMinor();

    const close = await store.performCashClose({
      countedCashMinor: expected,
      notes: 'Cuadre exacto',
    });

    expect(close.expectedCashMinor).toBe(expected);
    expect(close.countedCashMinor).toBe(expected);
    expect(close.differenceMinor).toBe(0);
    expect(close.differenceStatus).toBe('BALANCED');
    expect(store.activeClose()).toEqual(close);
  });

  // 5. faltante: counted < expected
  it('5. faltante cuando counted < expected', async () => {
    const expected = store.expectedCashMinor();
    const counted = expected - 1000; // S/ 10.00 faltante

    const close = await store.performCashClose({
      countedCashMinor: counted,
      notes: 'Faltante de 10 soles',
    });

    expect(close.differenceMinor).toBe(-1000);
    expect(close.differenceStatus).toBe('DEFICIT');
  });

  // 6. sobrante: counted > expected
  it('6. sobrante cuando counted > expected', async () => {
    const expected = store.expectedCashMinor();
    const counted = expected + 1500; // S/ 15.00 sobrante

    const close = await store.performCashClose({
      countedCashMinor: counted,
      notes: 'Sobrante de 15 soles',
    });

    expect(close.differenceMinor).toBe(1500);
    expect(close.differenceStatus).toBe('SURPLUS');
  });

  // 7. dashboard refleja nueva venta
  it('7. dashboard refleja nueva venta a través de señales consolidadas', async () => {
    const initialCollected = store.totalCollectedMinor();
    const initialPlin = store.cashPosition().digitalTotals.PLIN;

    await store.createSale({
      amountMinor: 5000,
      paymentMethod: 'PLIN',
    });

    expect(store.totalCollectedMinor()).toBe(initialCollected + 5000);
    expect(store.cashPosition().digitalTotals.PLIN).toBe(initialPlin + 5000);
    expect(store.sales()[0].amountMinor).toBe(5000);
  });

  // 8. payment status manual nunca aparece como "Confirmado"
  it('8. payment status manual nunca aparece como Confirmado', async () => {
    await store.createSale({
      amountMinor: 2500,
      paymentMethod: 'YAPE',
    });

    const payments = store.payments();
    for (const payment of payments) {
      // Must only be REGISTERED or PENDING
      expect(payment.status).not.toBe('CONFIRMED');
      expect(payment.status).not.toBe('Confirmado');
      expect(['REGISTERED', 'PENDING']).toContain(payment.status);
    }
  });

  it('does not allow editing or performing another close once closed', async () => {
    await store.performCashClose({
      countedCashMinor: store.expectedCashMinor(),
    });

    await expect(
      store.performCashClose({
        countedCashMinor: store.expectedCashMinor(),
      })
    ).rejects.toThrow('El cierre de caja ya ha sido realizado');
  });
});
