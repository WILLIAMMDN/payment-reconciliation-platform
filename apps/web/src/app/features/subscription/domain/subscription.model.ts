export type EntitlementValueType = 'BOOLEAN' | 'LIMIT';
export type SubscriptionStatus = 'ACTIVE' | 'INACTIVE';

export interface PlanEntitlement {
  readonly key: string;
  readonly display_name: string;
  readonly description: string | null;
  readonly value_type: EntitlementValueType;
  readonly boolean_value: boolean | null;
  readonly limit_value: number | null;
  readonly is_visible: boolean;
  readonly sort_order: number;
}

export interface Plan {
  readonly id: string;
  readonly code: string;
  readonly display_name: string;
  readonly description: string | null;
  readonly is_active: boolean;
  readonly is_visible: boolean;
  readonly sort_order: number;
  readonly entitlements: readonly PlanEntitlement[];
}

export interface BusinessSubscription {
  readonly id: string;
  readonly status: SubscriptionStatus;
  readonly plan: Plan;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ResolvedCapability {
  readonly key: string;
  readonly display_name: string;
  readonly description: string | null;
  readonly value_type: EntitlementValueType;
  readonly enabled: boolean;
  readonly boolean_value: boolean | null;
  readonly limit: number | null;
  readonly usage: number | null;
  readonly is_visible: boolean;
  readonly sort_order: number;
}

export interface SubscriptionOverview {
  readonly business_id: string;
  readonly subscription: BusinessSubscription | null;
  readonly capabilities: readonly ResolvedCapability[];
  readonly billing_management_configured: false;
}

export type SubscriptionViewState = 'loading' | 'empty' | 'error' | 'ready';
