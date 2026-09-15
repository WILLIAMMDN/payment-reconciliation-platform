# SaaS plans, subscriptions and entitlements

## Scope

This module describes which SaaS plan is currently assigned to a `Business` and which
semantic product capabilities that plan configures. It does not process money and it is
not the team membership model.

- `Membership` answers: *which user belongs to this Business and with which RBAC role?*
- `BusinessSubscription` answers: *which SaaS plan is assigned to this Business?*
- `Entitlement` answers: *which semantic product capability or limit does that plan define?*

The authorization order is always identity and active membership, then RBAC permission,
then (only where explicitly implemented) a subscription entitlement. An entitlement can
never grant access to another Business, replace `X-Business-Id`, or grant an RBAC action.

## Existing product decisions audit

At implementation time the canonical product documents defined no commercial plan names,
prices, billing currency, billing cycle, limits, tax behavior, cancellation policy, or
billing provider. They only listed plans/subscriptions as a future SaaS administration
concern. Consequently:

- the migration does not seed plans, including no automatic `BETA` plan;
- the catalog is operator-configured data and may validly be empty;
- price, renewal and charge fields do not exist in the model or API;
- there is no checkout, assignment endpoint, simulated renewal or provider SDK;
- no sales, payments, reconciliation or closing flow is entitlement-enforced.

## Model

### Plan

Global catalog record shared by all businesses. `code` is a stable technical identifier;
`display_name` and `description` are configurable presentation data. `is_active` controls
whether capabilities are currently available and whether the plan appears in the visible
catalog. `is_visible` and `sort_order` control catalog presentation.

An inactive plan remains readable when an existing `BusinessSubscription` references it,
so the state is diagnostic instead of silently substituting another plan.

### Entitlement

An entitlement belongs to a plan and is addressed by a semantic key such as
`reports.basic`, never by branching on a plan code. Values are relational and strictly
typed:

- `BOOLEAN`: `boolean_value` is required and `limit_value` must be null.
- `LIMIT`: non-negative `limit_value` is required and `boolean_value` must be null.

`display_name`, optional `description`, visibility and order support the factual “Mi plan”
screen without creating a marketing catalog.

### BusinessSubscription

Tenant-scoped current assignment with a unique `business_id`, a global `plan_id`, internal
`ACTIVE`/`INACTIVE` state, and creation/update timestamps. These states describe internal
capability availability only; they do not imply paid, trialing, past due, canceled, or any
other external billing lifecycle.

### Usage

No `plan_usage` table is created yet because the product documentation defines no usage
metric that can be calculated authoritatively. The API returns `usage: null`. A future metric
must identify a deterministic source, unit, aggregation window and tenant filter before it
can persist or expose usage.

## Central resolution

Backend `CapabilityResolver` and frontend `SubscriptionCapabilitiesService` answer:

- `has_entitlement(key)` / `hasEntitlement(key)`
- `limit_for(key)` / `limitFor(key)`
- `usage_for(key)` / `usageFor(key)`
- `is_feature_available(key)` / `isFeatureAvailable(key)`

Feature modules consume these semantic questions. They must not use checks such as
`plan.code == "PRO"`. Availability currently requires an active subscription, an active
plan, and a positive boolean or limit entitlement. Usage does not automatically enforce a
limit; enforcement requires a separately documented product rule.

## Frontend integration seam

`apps/web/src/app/features/subscription/public-api.ts` exports `SUBSCRIPTION_ROUTES`, the
read service, reactive store, capability resolver and public domain contracts. The feature
is intentionally not connected to `app.routes.ts` or global navigation in this change; the
orchestrator can lazy-load the exported routes later under its chosen URL.

## Adding an entitlement

1. Obtain a product decision defining the semantic capability and, for a limit, its exact
   unit and behavior.
2. Choose a stable lower-case key independent of commercial plan names.
3. Add a typed entitlement to the relevant real catalog rows through the reviewed catalog
   administration process (currently a controlled data migration/operation, not an API).
4. Consume the key through the central resolver after RBAC and tenant validation.
5. Add resolver, API and UI tests. If usage is exposed, add tests for its authoritative
   calculation and tenant isolation.

## Audit and future billing boundary

There is intentionally no runtime plan-assignment or catalog-mutation endpoint. This avoids
an unauthenticated administrative backdoor and avoids presenting a fake checkout. A future
billing/admin integration must own a provider adapter outside this domain, translate
provider facts into the small internal model, authorize management separately, protect
retries, and append an `audit_events` record with actor plus before/after in the same
transaction as every Business subscription change.

Provider customer IDs, prices, invoices, payment methods, taxes, renewals and cancellation
policies remain outside the current schema until a provider and business policy are chosen.
