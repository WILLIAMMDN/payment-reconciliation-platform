# Security v1

- OIDC/OAuth2; Keycloak es candidato OSS preferido si se auto-hospeda.
- Autorización inicial por business membership; roles: `OWNER`, `ADMIN`, `WORKER`. Matriz canónica de permisos en [PERMISSIONS.md](../security/PERMISSIONS.md).
- Principle of least privilege.
- Business ID seleccionado por el request y validado contra la identidad y membership; nunca se
  confía ciegamente desde el body o un header.
- Evidencias privadas; acceso mediante URLs firmadas de corta vida.
- Cifrado TLS en tránsito y cifrado del storage/DB en infraestructura.
- PII minimizada; no almacenar datos completos de cuentas/teléfonos si no son necesarios.
- Auditoría append-only para eventos sensibles.
- Rate limits para login, uploads, OCR y endpoints costosos.
- Validación MIME real + tamaño + magic bytes para uploads.
- Secrets fuera del repo.
- Logs sin comprobantes completos ni PII sensible.
