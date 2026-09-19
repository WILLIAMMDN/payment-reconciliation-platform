import { describe, expect, it } from 'vitest';

import { parseExternalSalesCsv } from './external-sales-csv';

describe('parseExternalSalesCsv', () => {
  it('groups item rows into immutable external sales', () => {
    const csv = [
      'external_sale_id,sale_number,external_branch_ref,external_register_ref,occurred_at,total_amount,currency,line_number,external_product_id,sku,description,quantity,unit_price,subtotal',
      'A-100,B001-100,URIPA,CAJA-01,2026-09-18T18:42:00-05:00,27.50,PEN,1,P-1,COCA-500,"Coca Cola, 500 ml",2,5.00,10.00',
      'A-100,B001-100,URIPA,CAJA-01,2026-09-18T18:42:00-05:00,27.50,PEN,2,P-2,DET-01,Detergente,1,12.50,12.50',
      'A-101,B001-101,ANDA,CAJA-02,2026-09-18T18:45:00-05:00,5.00,PEN,1,P-3,AGUA-1L,Agua,1,5.00,5.00',
    ].join('\n');

    const result = parseExternalSalesCsv(csv);

    expect(result.rowCount).toBe(3);
    expect(result.sales).toHaveLength(2);
    expect(result.sales[0].items).toHaveLength(2);
    expect(result.sales[0].items[0].description).toBe('Coca Cola, 500 ml');
    expect(result.sales[0].external_branch_ref).toBe('URIPA');
    expect(result.sales[1].external_sale_id).toBe('A-101');
  });

  it('rejects files missing required financial columns', () => {
    expect(() =>
      parseExternalSalesCsv('external_sale_id,description\nA-1,Producto'),
    ).toThrow(/external_branch_ref/);
  });
});
