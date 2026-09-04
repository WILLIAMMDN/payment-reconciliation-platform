# Security v1

- OIDC/OAuth2; Keycloak es candidato OSS preferido si se auto-hospeda.
- RBAC por tenant; roles iniciales: owner, manager, cashier, reviewer, platform_admin.
- Principle of least privilege.
- Tenant ID derivado de sesión/autorización, no confiado ciegamente desde body.
- Evidencias privadas; acceso mediante URLs firmadas de corta vida.
- Cifrado TLS en tránsito y cifrado del storage/DB en infraestructura.
- PII minimizada; no almacenar datos completos de cuentas/teléfonos si no son necesarios.
- Auditoría append-only para eventos sensibles.
- Rate limits para login, uploads, OCR y endpoints costosos.
- Validación MIME real + tamaño + magic bytes para uploads.
- Secrets fuera del repo.
- Logs sin comprobantes completos ni PII sensible.
