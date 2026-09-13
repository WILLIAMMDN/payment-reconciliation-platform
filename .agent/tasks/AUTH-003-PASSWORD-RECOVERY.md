# AUTH-003 — Recuperación de contraseña

## Scope
Cerrar el hueco explícito de “Recuperar acceso” del Screen Map usando Supabase Auth, sin mover ninguna autorización de producto fuera de FastAPI.

## Required behavior
- Solicitar reset por correo con `resetPasswordForEmail`.
- No revelar si el correo existe.
- Redirigir a `/login?recovery=1` y permitir definir una nueva contraseña mediante la sesión de recovery.
- Mantener Supabase confinado a `core/auth`.
- No exponer secret/service-role keys.
- Mantener desarrollo sin Supabase funcional.
- Añadir pruebas de servicio y UI.

## Out of scope
- Self-service signup.
- OAuth/social login.
- MFA.
- Rediseño visual amplio del login.

## Stop condition
Visual check, lint, typecheck, tests y build verdes en CI; squash merge mediante PR.
