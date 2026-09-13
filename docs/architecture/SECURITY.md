# Security v1

- Supabase Auth es el proveedor de autenticación desplegado. La API valida localmente sus
  access tokens asimétricos contra el JWKS público del proyecto; no usa secretos JWT ni claves
  `service_role`. La decisión y sus límites están en [ADR-008](../adr/ADR-008-supabase-auth.md).
- En `development` y `test` se conserva la identidad explícita por
  `X-Development-User-Id`; este mecanismo no puede habilitarse en `staging` ni `production`.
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

## Frontera de autenticación desplegada

- Toda ruta de producto acepta `Authorization: Bearer <access-token>`.
- La API exige firma `ES256` o `RS256`, issuer exacto
  `<SUPABASE_PROJECT_URL>/auth/v1`, audience `authenticated`, expiración vigente y claim `sub`
  con UUID válido.
- El JWKS se obtiene de
  `<issuer>/.well-known/jwks.json`, con timeout acotado y caché local máxima de 10 minutos.
- Un token válido crea idempotentemente solo el ancla `users.id = sub`. No crea membresías,
  roles, negocios ni permisos.
- `users`, `memberships`, RBAC y toda autorización financiera local siguen siendo la fuente
  autoritativa. Claims editables como `user_metadata` nunca autorizan acciones.
- Access tokens, refresh tokens y contraseñas no se persisten ni se registran en logs.

El contrato HTTP detallado está en
[AUTHENTICATION-API-CONTRACT.md](../api/AUTHENTICATION-API-CONTRACT.md).
