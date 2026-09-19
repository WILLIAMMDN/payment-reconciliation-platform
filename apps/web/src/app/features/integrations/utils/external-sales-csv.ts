import { ExternalSaleImport } from '../domain/external-pos.models';

const REQUIRED_HEADERS = [
  'external_sale_id',
  'external_branch_ref',
  'external_register_ref',
  'occurred_at',
  'total_amount',
  'currency',
  'line_number',
  'description',
  'quantity',
  'subtotal',
] as const;

function parseCsvRow(line: string): string[] {
  const values: string[] = [];
  let value = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === ',' && !quoted) {
      values.push(value.trim());
      value = '';
      continue;
    }
    value += char;
  }
  values.push(value.trim());
  return values;
}

export interface ExternalSalesCsvParseResult {
  readonly sales: readonly ExternalSaleImport[];
  readonly rowCount: number;
}

export function parseExternalSalesCsv(csvText: string): ExternalSalesCsvParseResult {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error('El CSV debe contener una cabecera y al menos una fila de venta.');
  }

  const headers = parseCsvRow(lines[0]).map((header) => header.trim().toLowerCase());
  for (const required of REQUIRED_HEADERS) {
    if (!headers.includes(required)) {
      throw new Error(`Falta la columna obligatoria "${required}".`);
    }
  }

  const indexOf = (name: string): number => headers.indexOf(name);
  const grouped = new Map<string, ExternalSaleImport>();

  for (let rowIndex = 1; rowIndex < lines.length; rowIndex += 1) {
    const cells = parseCsvRow(lines[rowIndex]);
    const cell = (name: string): string => cells[indexOf(name)]?.trim() ?? '';

    const externalSaleId = cell('external_sale_id');
    const description = cell('description');
    const quantity = cell('quantity');
    const subtotal = cell('subtotal');
    const lineNumber = Number.parseInt(cell('line_number'), 10);

    if (!externalSaleId || !description || !quantity || !subtotal || !Number.isInteger(lineNumber)) {
      throw new Error(`Fila ${rowIndex + 1}: datos de venta o producto incompletos.`);
    }

    const saleIdentity = [
      externalSaleId,
      cell('external_branch_ref'),
      cell('external_register_ref'),
      cell('occurred_at'),
      cell('total_amount'),
      cell('currency'),
    ].join('|');

    const item = {
      line_number: lineNumber,
      external_product_id: cell('external_product_id') || null,
      sku: cell('sku') || null,
      description,
      quantity,
      unit_price: cell('unit_price') || null,
      subtotal,
    };

    const existing = grouped.get(saleIdentity);
    if (existing) {
      grouped.set(saleIdentity, { ...existing, items: [...existing.items, item] });
      continue;
    }

    grouped.set(saleIdentity, {
      external_sale_id: externalSaleId,
      sale_number: cell('sale_number') || null,
      external_branch_ref: cell('external_branch_ref'),
      external_register_ref: cell('external_register_ref'),
      occurred_at: new Date(cell('occurred_at')).toISOString(),
      total_amount: cell('total_amount'),
      currency: cell('currency').toUpperCase(),
      items: [item],
      raw_payload: { import_source: 'CSV' },
    });
  }

  return { sales: [...grouped.values()], rowCount: lines.length - 1 };
}
