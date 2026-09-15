# PostgreSQL schema v1 — logical

## businesses
id, name, currency, timezone, operating_mode, workflow_mode, created_at, updated_at

`operating_mode`: `SOLO` o `TEAM`. Es contexto de producto/UX y no concede permisos;
la autorización depende exclusivamente del rol de la `Membership` activa.

`workflow_mode`: `FULL` o `DIGITAL_ONLY`, con default seguro `FULL`. Es configuracion
de producto/UX; no concede permisos ni reemplaza entitlements.

## users
id, created_at

## memberships
id, business_id, user_id, role, created_at
UNIQUE(business_id,user_id)

Roles iniciales: OWNER, ADMIN, WORKER.

## plans
id, code, display_name, description, is_active, is_visible, sort_order, created_at, updated_at
UNIQUE(code)

Catálogo SaaS global: no se duplica por Business. La migración no crea nombres comerciales,
precios, ciclos ni un plan beta implícito.

## plan_entitlements
id, plan_id, key, display_name, description, value_type, boolean_value, limit_value,
is_visible, sort_order
UNIQUE(plan_id,key)

`value_type`: `BOOLEAN` exige exclusivamente `boolean_value`; `LIMIT` exige exclusivamente
`limit_value >= 0`. La clave semántica desacopla capacidades de nombres de plan.

## business_subscriptions
id, business_id, plan_id, status, created_at, updated_at
UNIQUE(business_id)

`status`: `ACTIVE` o `INACTIVE`, como estado interno de disponibilidad, no como estado de un
proveedor de cobro. No existe tabla de uso hasta definir una métrica autoritativa calculable.

`Business` es la entidad de producto. "Tenant" se reserva para describir el aislamiento técnico;
las tablas siguientes son futuras y usarán `business_id`, no una entidad `Tenant` duplicada.

## branches
id, business_id, name, address_text, status

## registers
id, business_id, branch_id, name, code, status
UNIQUE(business_id,code)

## shifts
id, business_id, register_id, opened_by_user_id, closed_by_user_id, opened_at, closed_at, opening_cash, status

## sales
id, business_id, branch_id, register_id, shift_id, created_by_user_id, sale_number, currency, gross_amount, discount_amount, total_amount, status, occurred_at
UNIQUE(business_id,sale_number)

## sale_items
id, business_id, sale_id, description, quantity NUMERIC(12,3), unit_price NUMERIC(18,2), line_total NUMERIC(18,2)

## payment_accounts
id, business_id, provider_code, institution_code, account_alias, destination_fingerprint, status

## payments
id, business_id, shift_id NULL, created_by_user_id, payment_account_id, method, provider_code,
institution_code, currency, amount, occurred_at, reference, verification_status, duplicate_status,
source, client_capture_id NULL, reversed_payment_id, created_at

Persistencia Capture V2: `source` es `QADRA_SALE`, `QUICK_CAPTURE` o el valor reservado
`EXTERNAL_SYSTEM`; `client_capture_id UUID` es nullable y unico por Business.
`QADRA_SALE` exige Shift y asignacion total. `QUICK_CAPTURE` exige medio digital y
`client_capture_id`, permite `shift_id NULL` y no fabrica Sale ni Shift.

## payment_allocations
id, business_id, payment_id, sale_id, amount
UNIQUE(payment_id,sale_id)

## payment_evidence
id, business_id, payment_id, storage_key, sha256, mime_type, size_bytes, evidence_type, capture_source, status, captured_at, created_at

## payment_evidence_extractions
id, business_id, evidence_id, engine, engine_version, status, attempts, raw_text,
fields_json JSONB, overall_confidence INTEGER, error_code, started_at, completed_at, created_at
UNIQUE(evidence_id)

## payment_evidence_reviews
id, business_id, evidence_id, extraction_id, revision, reviewed_by_user_id,
corrections_json JSONB, effective_fields_json JSONB, reason, created_at
UNIQUE(evidence_id,revision)

Rows are append-only at the database boundary: `UPDATE` and `DELETE` are rejected.
Composite foreign keys bind the evidence, extraction, and reviewer membership to the
same Business. `revision > 0`; the effective review is the greatest revision for an
evidence. OCR `raw_text`, `fields_json`, and `overall_confidence` remain immutable.

## payment_duplicate_candidates
id, business_id, payment_a_id, payment_b_id, detected_by, signals_json JSONB, status,
created_at, updated_at

`payment_a_id < payment_b_id`; `UNIQUE(business_id,payment_a_id,payment_b_id)`. Both
Payment foreign keys are composite with `business_id`, so a pair cannot cross tenants.
`status` is `ACTIVE` or `SUPERSEDED`; superseding preserves the durable row and its last
explanatory signal codes. `detected_by` is `AUTOMATIC_BASIC_V1`. No raw OCR, operation
code, recipient, image, storage credential, or presigned URL is stored.

## reconciliation_runs
id, business_id, shift_id, status, started_at, completed_at, created_by_user_id, request_id,
cash_close_difference NUMERIC(19,4), created_at
UNIQUE(id,business_id)
INDEX(business_id,shift_id,status,completed_at)

`status`: `RUNNING`, `COMPLETED`, `FAILED`.
Foreign keys are composite with `business_id` to enforce strict tenant isolation against
`businesses`, `shifts`, and `memberships` (for creator membership validation).
Snapshots are append-preserved and immutable once completed.

## reconciliation_anomalies
id, business_id, reconciliation_run_id, shift_id, type, status, sale_id, payment_id,
related_payment_id, expected_amount NUMERIC(19,4), observed_amount NUMERIC(19,4), currency,
details_json JSONB, created_at

`type`: `SALE_WITHOUT_PAYMENT`, `PAYMENT_WITHOUT_SALE`, `POSSIBLE_DUPLICATE_PAYMENT`,
`CONFIRMED_DUPLICATE_PAYMENT`, `PAYMENT_AMOUNT_MISMATCH`, `DECLARED_METHOD_MISMATCH`.
`status`: `OPEN`.
Composite foreign keys bind `reconciliation_run_id`, `shift_id`, `sale_id`, `payment_id`,
and `related_payment_id` to the active `business_id`.
Rows are append-only at the database boundary via a PostgreSQL trigger (`reconciliation_anomalies_append_only`);
mutation and deletion are rejected.

Note on Capture V2:
`PAYMENT_WITHOUT_SALE` aplica a inconsistencias dentro de una reconciliacion de Shift.
Un `QUICK_CAPTURE` sin Shift no es anomalia: se concilia por el resumen digital de periodo.

## cash_movements
id, business_id, shift_id, type, amount, reason, created_by_user_id, occurred_at

## cash_closes
id, business_id, shift_id, expected_cash, counted_cash, difference_amount, status, closed_by_user_id, closed_at

## audit_events
id, business_id, actor_user_id, actor_type, entity_type, entity_id, action, before_json
JSONB, after_json JSONB, request_id, occurred_at

`actor_type` is `USER` with a non-null `actor_user_id`, or `SYSTEM` with a null
`actor_user_id`. Automatic duplicate detection uses `SYSTEM` and never impersonates the
uploader or reviewer.

## idempotency_keys
id, business_id, key, command_name, target_id, request_hash, actor_user_id,
response_status, response_body JSONB, result_entity_type, result_entity_id,
created_at, completed_at, expires_at
UNIQUE(business_id,key)

La creación de Business usa además una clave idempotente única por
`(actor_user_id,key)` para el comando `CREATE_BUSINESS`, porque todavía no existe un
Business activo al iniciar el onboarding.

## outbox_events
id, business_id, event_type, aggregate_type, aggregate_id, payload JSONB, occurred_at, published_at, attempts
