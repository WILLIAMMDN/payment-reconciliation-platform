# PostgreSQL schema v1 — logical

## tenants
id, legal_name, display_name, business_type, timezone, currency, status, created_at

## users
id, email, phone, display_name, status, created_at

## memberships
id, tenant_id, user_id, role, status, created_at
UNIQUE(tenant_id,user_id)

## branches
id, tenant_id, name, address_text, status

## registers
id, tenant_id, branch_id, name, code, status
UNIQUE(tenant_id,code)

## shifts
id, tenant_id, register_id, opened_by_user_id, closed_by_user_id, opened_at, closed_at, opening_cash, status

## sales
id, tenant_id, branch_id, register_id, shift_id, created_by_user_id, sale_number, currency, gross_amount, discount_amount, total_amount, status, occurred_at
UNIQUE(tenant_id,sale_number)

## sale_items
id, tenant_id, sale_id, description, quantity NUMERIC(12,3), unit_price NUMERIC(18,2), line_total NUMERIC(18,2)

## payment_accounts
id, tenant_id, provider_code, institution_code, account_alias, destination_fingerprint, status

## payments
id, tenant_id, shift_id, created_by_user_id, payment_account_id, method, provider_code, institution_code, currency, amount, occurred_at, reference, verification_status, duplicate_status, source, reversed_payment_id, created_at

## payment_allocations
id, tenant_id, payment_id, sale_id, amount
UNIQUE(payment_id,sale_id)

## payment_evidence
id, tenant_id, payment_id, storage_key, sha256, mime_type, size_bytes, evidence_type, capture_source, status, captured_at, created_at

## extractions
id, tenant_id, evidence_id, engine, engine_version, raw_payload JSONB, normalized_payload JSONB, confidence NUMERIC(5,4), status, created_at

## reconciliations
id, tenant_id, scope_type, scope_id, status, expected_amount, observed_amount, difference_amount, confidence, rule_version, created_at

## anomalies
id, tenant_id, reconciliation_id, code, severity, entity_type, entity_id, amount, explanation, status, resolved_by_user_id, resolved_at

## cash_movements
id, tenant_id, shift_id, type, amount, reason, created_by_user_id, occurred_at

## cash_closes
id, tenant_id, shift_id, expected_cash, counted_cash, difference_amount, status, closed_by_user_id, closed_at

## audit_events
id, tenant_id, actor_user_id, entity_type, entity_id, action, before_json JSONB, after_json JSONB, request_id, occurred_at

## idempotency_keys
id, tenant_id, key, request_hash, response_status, response_body JSONB, expires_at
UNIQUE(tenant_id,key)

## outbox_events
id, tenant_id, event_type, aggregate_type, aggregate_id, payload JSONB, occurred_at, published_at, attempts
