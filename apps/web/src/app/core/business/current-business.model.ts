/**
 * Canonical operating modes and membership roles per AUTHZ-001 and PRODUCT-FLOW-001A.
 */
export type BusinessOperatingMode = 'SOLO' | 'TEAM';
export type BusinessWorkflowMode = 'FULL' | 'DIGITAL_ONLY';
export type BusinessRole = 'OWNER' | 'ADMIN' | 'WORKER';

/**
 * Effective role/workflow actions returned directly by GET /api/v1/businesses/current.
 */
export type Permission =
  | 'create_branch'
  | 'view_branch'
  | 'create_register'
  | 'view_register'
  | 'open_shift'
  | 'view_shift'
  | 'view_sale'
  | 'view_payment'
  | 'view_subscription'
  | 'manage_subscription'
  | 'create_sale'
  | 'create_cash_payment'
  | 'create_digital_payment'
  | 'create_payment_evidence'
  | 'review_payment_evidence'
  | 'create_cash_movement'
  | 'reverse_cash_movement'
  | 'declare_observed_cash'
  | 'close_shift'
  | 'resolve_reconciliation_anomaly'
  | 'view_financial_audit'
  | 'manage_members'
  | 'manage_business'
  | 'manage_business_settings'
  | 'manage_branch'
  | 'manage_register';

/**
 * A business available to the authenticated user via GET /api/v1/businesses.
 */
export interface UserBusiness {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly timezone: string;
  readonly operating_mode: BusinessOperatingMode;
  readonly workflow_mode?: BusinessWorkflowMode;
  readonly role: BusinessRole;
}

/**
 * Current validated active business domain model.
 */
export interface CurrentBusiness {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly timezone: string;
  readonly operating_mode: BusinessOperatingMode;
  readonly workflow_mode?: BusinessWorkflowMode;
  readonly role: BusinessRole;
  readonly permissions: readonly Permission[];
  readonly created_at: string;
  readonly updated_at: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

/**
 * Wire response format from GET /api/v1/businesses/current.
 */
export interface CurrentBusinessResponse {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly timezone: string;
  readonly operating_mode: BusinessOperatingMode;
  readonly workflow_mode?: BusinessWorkflowMode;
  readonly role: BusinessRole;
  readonly permissions: readonly Permission[];
  readonly created_at: string;
  readonly updated_at: string;
}

/**
 * Payload for POST /api/v1/businesses.
 */
export interface BusinessCreateDto {
  readonly name: string;
  readonly operating_mode: BusinessOperatingMode;
  readonly workflow_mode?: BusinessWorkflowMode;
  readonly currency: 'PEN';
  readonly timezone: string;
}

/**
 * Wire response format from POST /api/v1/businesses.
 */
export interface BusinessCreateResponse {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly timezone: string;
  readonly operating_mode: BusinessOperatingMode;
  readonly workflow_mode?: BusinessWorkflowMode;
  readonly role: BusinessRole;
  readonly created_at: string;
  readonly updated_at: string;
}

/**
 * Payload for PATCH /api/v1/businesses/current.
 */
export interface BusinessUpdateDto {
  readonly name?: string;
  readonly timezone?: string;
  readonly operating_mode?: BusinessOperatingMode;
  readonly workflow_mode?: BusinessWorkflowMode;
}
