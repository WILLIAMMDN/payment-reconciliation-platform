# External POS Integration API Contract

Status: first implementation slice for merchant-owned POS/ERP coexistence.

## Product boundary

Qadra does not replace the merchant POS in this workflow. The external POS remains the source of truth for
commercial sale detail. Qadra imports a durable copy of the sale context needed for payment control,
associates digital declarations with that external sale, and reuses the existing payment evidence/OCR,
duplicate detection, review, and reconciliation pipeline.

No receipt OCR is required to reconstruct products in this flow.

## Concepts

- ExternalSystem: one configured merchant POS/ERP source.
- ExternalLocationMapping: maps the POS branch/register references to Qadra Branch/Register context.
- ExternalSale: immutable imported commercial fact from the POS.
- ExternalSaleItem: product/article line supplied by the POS. It is descriptive imported data and does not
  mutate the frozen FIN-001 Sale aggregate.
- Payment(source=EXTERNAL_SYSTEM): digital payment declaration linked to one imported external sale.

## Endpoints

All routes are tenant-scoped under the authenticated active Business.

### Configure an external system

POST /api/v1/external-pos/systems

Requires manage_business_settings.

### Map external branch/register references

POST /api/v1/external-pos/systems/{external_system_id}/mappings

Requires manage_business_settings.

Example mapping:

~~~json
{
  "external_branch_ref": "URIPA",
  "external_register_ref": "CAJA-01",
  "branch_id": "<qadra-branch-uuid>",
  "register_id": "<qadra-register-uuid>"
}
~~~

### Import a sale

POST /api/v1/external-pos/systems/{external_system_id}/sales

Requires manage_business_settings and Idempotency-Key.

Money is transported as exact decimal strings.

~~~json
{
  "external_sale_id": "A-004381",
  "sale_number": "B001-004381",
  "external_branch_ref": "URIPA",
  "external_register_ref": "CAJA-01",
  "total_amount": "27.50",
  "currency": "PEN",
  "occurred_at": "2026-09-18T18:42:00-05:00",
  "items": [
    {
      "line_number": 1,
      "external_product_id": "P-100",
      "sku": "COCA-500",
      "description": "Coca Cola 500 ml",
      "quantity": "2",
      "unit_price": "5.00",
      "subtotal": "10.00"
    }
  ],
  "raw_payload": {}
}
~~~

The external identifier is unique per Business + ExternalSystem. Retrying the same immutable sale is safe;
changing its financial identity produces a conflict.

### Read imported sales

- GET /api/v1/external-pos/sales
- GET /api/v1/external-pos/sales/{sale_id}

Requires view_payment.

### Record a digital payment for an imported sale

POST /api/v1/external-pos/sales/{sale_id}/payments

Requires create_digital_payment and Idempotency-Key.

~~~json
{
  "client_capture_id": "<stable-client-uuid>",
  "method": "YAPE",
  "amount": "27.50",
  "currency": "PEN",
  "occurred_at": "2026-09-18T18:43:00-05:00"
}
~~~

The resulting Payment has source=EXTERNAL_SYSTEM, external_sale_id=<imported-sale-uuid>,
no fabricated Qadra Shift or internal Sale, and full compatibility with the existing
PaymentEvidence endpoints.

For this first slice, one external digital declaration must equal the external sale total. Split-tender and
partial-payment semantics require a separate explicit contract.

## PLAZITA example

~~~text
PLAZITA POS
  -> sale A-004381 (Uripa / Caja 01)
  -> Qadra ExternalSale + imported items
  -> Yape capture
  -> Payment(source=EXTERNAL_SYSTEM)
  -> PaymentEvidence photo
  -> existing OCR / review / duplicate / reconciliation pipeline
~~~

Uripa and Andahuaylas remain separate Branch contexts under the same Business and can therefore be
aggregated or filtered centrally without duplicating the merchant's POS.
