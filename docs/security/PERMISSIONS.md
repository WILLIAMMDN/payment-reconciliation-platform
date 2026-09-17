# Canonical Permission Matrix & Access Control Specification

Status: Frozen by **AUTHZ-001**, extended by **VS02-004** for human evidence review,
corrected by **FLOW-STABILIZATION-001-API** for operational Sale and Payment reads,
extended by **TEAM-API-001** for team governance, and extended by the subscription foundation
for read-only SaaS plan visibility. Workflow enforcement now constrains role permissions to
the capabilities valid for `FULL` or `DIGITAL_ONLY` product operation.

This document defines the formal authorization policy, role definitions, permission matrix, operational enforcement, and denial semantics for the platform.

---

## 1. Roles

The platform models multi-tenant authorization through explicit business memberships. Within any business, an authenticated user holds exactly one active role:

| Role | Definition | Intended Actor |
| :--- | :--- | :--- |
| `OWNER` | Full operational, financial, and governance authority over the business. Sole operator in *"Trabajo solo"* or business owner in *"Tengo equipo"*. | Business owner, proprietor, sole trader. |
| `ADMIN` | Administrative, supervisory, and operational management within the business. Can configure infrastructure (branches, registers) and supervise/audit operations. | General manager, store supervisor, head administrator. |
| `WORKER` | Frontline operational execution under the principle of least privilege. Limited to daily register operation, shift execution, and cashier duties. | Cashier, sales clerk, store associate. |

---

## 2. Core Principles

1. **Principle of Least Privilege**: Frontline workers (`WORKER`) receive only permissions required for cashier duties. Infrastructure configuration, movement reversal, and financial audit logs are restricted to management.
2. **Separation of Duties**: Operational cash corrections (such as movement reversals) require supervisory authorization (`ADMIN` or `OWNER`) to eliminate unauthorized drawer alterations and fraud vectors.
3. **Multi-Tenant Business Isolation**: Authorization is strictly evaluated within the active validated `BusinessContext`. Privileges in Business A never grant access to Business B.
4. **Autonomous Solo Operator (*"Trabajo solo"*)**: An `OWNER` can execute every operational and financial capability directly. The platform never requires an artificial `WORKER` account to run daily sales or shifts.
5. **Team Delegation (*"Tengo equipo"*)**: In multi-user stores, `WORKER` users independently open shifts, record sales, take cash payments, record authorized operational movements, and close their own shifts without administrative bottlenecking.
6. **Identity and Membership Lifecycle**: One authentication account represents one person. Memberships are never physically deleted; `INACTIVE` memberships cannot establish `BusinessContext`. Invitations grant only `ADMIN` or `WORKER`, persist only a one-way token hash, and require a normalized authenticated-email match for acceptance.
7. **Workflow Does Not Grant Authority**: `operating_mode` (`SOLO` / `TEAM`) remains a product
   experience choice. `workflow_mode` (`FULL` / `DIGITAL_ONLY`) can only remove capabilities from
   the Membership role; it never grants capabilities or changes plan entitlements. Effective
   permissions are `ROLE_PERMISSIONS ∩ WORKFLOW_PERMISSIONS`. Standalone digital capture still
   requires `create_digital_payment`; its evidence lifecycle still requires the existing evidence
   permissions.

---

## 3. Canonical RBAC Matrix

Allowed values:
- `ALLOW`: Permitted unconditionally within the validated business context.
- `DENY`: Strictly forbidden for this role.
- `CONDITIONAL`: Permitted only when specific operational/domain invariants are satisfied (detailed below).

| ACTION | OWNER | ADMIN | WORKER | RATIONALE |
| :--- | :---: | :---: | :---: | :--- |
| **Operational Actions (Enforced v1)** | | | | |
| `create_branch` | `ALLOW` | `ALLOW` | `DENY` | Establishing physical branch locations is an administrative/ownership governance task. Frontline workers must not create branches. |
| `view_branch` | `ALLOW` | `ALLOW` | `ALLOW` | All business members require visibility of branches to operate registers and verify location context. |
| `create_register` | `ALLOW` | `ALLOW` | `DENY` | Provisioning points of sale and cash drawers is an administrative setup task. Workers must not create registers. |
| `view_register` | `ALLOW` | `ALLOW` | `ALLOW` | Cashiers and managers need to view registers to monitor operational state, select drawers, and open shifts. |
| `open_shift` | `ALLOW` | `ALLOW` | `ALLOW` | Cashiers open shifts as part of daily operations. Owners and admins can also open shifts (*"Trabajo solo"* or shift coverage). |
| `view_shift` | `ALLOW` | `ALLOW` | `ALLOW` | All roles need visibility into shift state (e.g., active shift on register) to operate and supervise. |
| `view_sale` | `ALLOW` | `ALLOW` | `ALLOW` | Sale history and Sale detail are operational views required by daily cashier work. They expose immutable Sale facts, not financial audit snapshots. |
| `view_payment` | `ALLOW` | `ALLOW` | `ALLOW` | Payment history, Payment detail, allocation, evidence status, extraction, and duplicate-candidate reads are operational views. They do not expose audit before/after snapshots. |
| `manage_members` | `ALLOW` | `DENY` | `DENY` | Invitations, member listing, role changes, and membership activation are ownership governance. OWNER memberships are immutable and cannot be deactivated. |
| `view_subscription` | `ALLOW` | `ALLOW` | `DENY` | Owners and administrators may inspect the active Business plan and capabilities. This does not grant billing mutation authority. |
| `manage_subscription` | `ALLOW` | `DENY` | `DENY` | Reserved authority for a future secure billing/admin boundary. No runtime mutation endpoint exists in the current foundation. |
| **Financial Actions (Enforced in FIN-001 / FIN-002 / VS02)** | | | | |
| `create_sale` | `ALLOW` | `ALLOW` | `ALLOW` | Recording commercial sales obligations is a core cashier activity, also executable by owners/admins. |
| `create_cash_payment` | `ALLOW` | `ALLOW` | `ALLOW` | Receiving physical cash and recording payment tender is performed at the point of sale. |
| `create_digital_payment` | `ALLOW` | `ALLOW` | `ALLOW` | Recording digital payment declarations (Yape, Plin, Bank Transfer) is a routine point-of-sale operation. |
| `create_payment_evidence` | `ALLOW` | `ALLOW` | `ALLOW` | Capturing and uploading evidence receipts for payments is a routine point-of-sale operation. |
| `review_payment_evidence` | `ALLOW` | `ALLOW` | `ALLOW` | Inspecting and correcting OCR output is operationally required; access remains constrained to the validated Business and tenant-safe Payment/Evidence lookup. |
| `create_cash_movement` | `ALLOW` | `ALLOW` | `CONDITIONAL` | **Condition**: In *"Tengo equipo"*, allowed only for routine movements (`CASH_IN`, `PAYOUT`, `CASH_DROP`) on an active shift operated by the worker, with a mandatory reason. `REVERSAL` is strictly prohibited under this action. Owners/Admins may record movements on any open shift in the business. |
| `reverse_cash_movement` | `ALLOW` | `ALLOW` | `DENY` | Reversals negate previous cash movements. Separation of duties requires supervisor (`ADMIN`) or `OWNER` authorization to prevent drawer fraud. |
| `declare_observed_cash` | `ALLOW` | `ALLOW` | `CONDITIONAL` | **Condition**: In *"Tengo equipo"*, workers declare physical cash count only for the shift they operated upon closing. Owners and Admins can declare observed cash for any shift. |
| `close_shift` | `ALLOW` | `ALLOW` | `CONDITIONAL` | **Condition**: Workers may close only the shift they opened/operated, provided counted cash is declared atomically as required by `FIN-SPEC-001`. Owners and admins may close any shift. |
| `view_financial_audit` | `ALLOW` | `ALLOW` | `DENY` | Audit logs contain sensitive before/after transaction snapshots, actor history, and discrepancy details. Principle of least privilege restricts access to management. |
| `resolve_reconciliation_anomaly` | `ALLOW` | `ALLOW` | `DENY` | Documenting human resolution and explanation of shift reconciliation anomalies is restricted to OWNER and ADMIN for supervisory oversight and separation of duties. Workers cannot resolve audit discrepancies on their own shifts. Excluded from DIGITAL_ONLY workflow. |

---

## 4. Operational Contexts

### 4.0 Workflow capability boundary

`FULL` permits the complete RBAC matrix above. `DIGITAL_ONLY` excludes Sale reads/writes,
cash Payments, Register operations, Shift reads/writes, cash movements, observed-cash declaration,
cash close and physical-cash reconciliation. It retains role-valid business governance, Branch
context, digital Payment reads/writes, evidence/review, subscription visibility and financial audit.
Resource-specific conditions still apply after this workflow intersection.

### 4.1 "Trabajo solo" (Solo Owner Operator)
- Single actor holding `OWNER` membership.
- Operates branches, registers, shifts, sales, payments, movements, and closing without restrictions.
- Can reverse mistaken movements, view financial audit trails, and declare closing cash directly.
- **Invariant**: No secondary or artificial user creation is required.

### 4.2 "Tengo equipo" (Team Operations)
- **Store Associate (`WORKER`)**:
  - Views branch and register list.
  - Opens own shift with physical opening cash.
  - Records sales and cash payments.
  - Views tenant-scoped Sale and Payment history/details, evidence status, OCR results,
    and duplicate-candidate explanations required to complete daily operation.
  - Drops excess cash to the safe (`CASH_DROP`) or records urgent store supply payout (`PAYOUT`) with reason.
  - Counts cash and closes own shift at end of day.
  - Cannot create registers, reverse past movements, or inspect sensitive audit logs.
- **Supervisor / Manager (`ADMIN`)**:
  - Configures branches and registers.
  - Authorizes and performs compensating reversals for erroneous movements.
  - Closes abandoned or disputed shifts if necessary.
  - Reviews financial audit trails and cash discrepancy reports.
- **Owner (`OWNER`)**:
  - Master authority over all branches, personnel roles, audit logs, and reconciliations.

---

## 5. Denial Semantics & Boundary Errors

The platform strictly differentiates three access failure layers to preserve security and multi-tenant isolation:

```text
Request
  │
  ├─ 1. Identity & Membership Gate (get_business_context)
  │      User has NO membership in requested business?
  │      ──> HTTP 403 Forbidden [application_code: "business_access_denied"]
  │
  ├─ 2. Permission Gate (RequirePermission)
  │      User has membership, but role lacks required action?
  │      ──> HTTP 403 Forbidden [application_code: "permission_denied"]
  │
  └─ 3. Domain Entity Scoping Gate (use_cases / queries)
         Entity ID does not exist within validated business?
         ──> HTTP 404 Not Found [application_code: "*_not_found"]
```

### Critical Rules:
1. **Never leak resource existence across tenants**: If User B (Business B) queries a branch ID belonging to Business A, the response must be `HTTP 404 Not Found` (`branch_not_found`), **never** `403 Forbidden`.
2. **Missing Membership vs Insufficient Permission**:
   - Lack of tenant membership yields `HTTP 403` with `application_code: "business_access_denied"`.
   - Valid membership with insufficient role permissions yields `HTTP 403` with `application_code: "permission_denied"`.

---

## 6. BusinessContext and RBAC Implementation Architecture

Authorization is centralized and decoupled from router handlers:

1. **Domain Permission Enum** (`recon_api.modules.businesses.domain.permissions.Permission`):
   Codifies the canonical operational and financial permissions. `view_sale` and
   `view_payment` are separate from `view_financial_audit`; granting either operational
   read never grants access to sensitive audit events.
2. **Policy Evaluator** (`recon_api.modules.businesses.domain.permissions.AuthorizationPolicy`):
   Contains canonical `ROLE_PERMISSIONS` and `WORKFLOW_PERMISSIONS` dictionaries and evaluates
   their intersection.
3. **Reusable FastAPI Dependency** (`recon_api.modules.businesses.presentation.dependencies.RequirePermission`):
   Callable dependency class taking a `Permission` and resolving `get_business_context`. Routers declare:
   ```python
   context: Annotated[
       BusinessContext, Depends(require_permission(Permission.CREATE_BRANCH))
   ]
   ```
4. **No Router Logic Leaks**: Routers never inspect `context.membership.role` directly using `if/else` statements.
5. **Role-aware UX Context**: `GET /api/v1/businesses/current` returns `role`, `workflow_mode`
   and effective `permissions` directly from `AuthorizationPolicy`; it does not maintain a second
   permission matrix. This list represents the role/workflow intersection.
   `CONDITIONAL` capabilities such as `close_shift` are included for an eligible
   `WORKER`, but concrete domain invariants (for example, ownership of the active shift)
   must still pass. The response never implies resource-specific facts such as
   `can_close_current_shift=true`.
