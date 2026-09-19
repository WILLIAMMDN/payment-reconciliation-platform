export type ExternalSystemStatus = 'ACTIVE' | 'INACTIVE';
export type ExternalPaymentMethod = 'YAPE' | 'PLIN' | 'BANK_TRANSFER';

export interface ExternalSystemRead {
  readonly id: string;
  readonly business_id: string;
  readonly name: string;
  readonly system_type: string;
  readonly status: ExternalSystemStatus;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ExternalSystemCreate {
  readonly name: string;
  readonly system_type?: string;
}

export interface ExternalLocationMappingRead {
  readonly id: string;
  readonly business_id: string;
  readonly external_system_id: string;
  readonly external_branch_ref: string;
  readonly external_register_ref: string;
  readonly branch_id: string;
  readonly register_id: string | null;
  readonly created_at: string;
}

export interface ExternalLocationMappingCreate {
  readonly external_branch_ref: string;
  readonly external_register_ref: string;
  readonly branch_id: string;
  readonly register_id?: string | null;
}

export interface ExternalSaleItemImport {
  readonly line_number: number;
  readonly external_product_id?: string | null;
  readonly sku?: string | null;
  readonly description: string;
  readonly quantity: string;
  readonly unit_price?: string | null;
  readonly subtotal: string;
}

export interface ExternalSaleImport {
  readonly external_sale_id: string;
  readonly sale_number?: string | null;
  readonly external_branch_ref: string;
  readonly external_register_ref: string;
  readonly total_amount: string;
  readonly currency: string;
  readonly occurred_at: string;
  readonly items: readonly ExternalSaleItemImport[];
  readonly raw_payload?: Record<string, unknown>;
}

export interface ExternalSaleItemRead extends ExternalSaleItemImport {
  readonly id: string;
  readonly currency: string;
}

export interface ExternalSaleRead {
  readonly id: string;
  readonly business_id: string;
  readonly external_system_id: string;
  readonly external_sale_id: string;
  readonly sale_number: string | null;
  readonly branch_id: string;
  readonly register_id: string | null;
  readonly external_branch_ref: string;
  readonly external_register_ref: string;
  readonly total_amount: string;
  readonly currency: string;
  readonly occurred_at: string;
  readonly imported_at: string;
  readonly items: readonly ExternalSaleItemRead[];
}

export interface ExternalSalePaymentCreate {
  readonly client_capture_id: string;
  readonly method: ExternalPaymentMethod;
  readonly amount: string;
  readonly currency: string;
  readonly occurred_at: string;
}
