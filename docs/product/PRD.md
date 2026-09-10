# PRD v1

## Problema
Pequeños comercios peruanos reciben pagos por múltiples medios (Yape, Plin, transferencias, efectivo y otros), registran ventas de forma fragmentada y al cierre no siempre pueden explicar por qué la caja no cuadra.

## Propuesta
Una plataforma que registra ventas, recibe evidencia de cobro, identifica el medio de pago, valida consistencia, asocia pagos con ventas, detecta anomalías y explica diferencias de caja.

## Usuario inicial
- Persona que trabaja sola en bodega/botica.
- Dueño con pocos trabajadores/cajas.

## Promesa
“Registra tus ventas, verifica tus cobros y descubre por qué tu caja no cuadra.”

## Principios
- Conciliación como núcleo.
- Adaptable a trabajo solo o con equipo.
- Cámara/galería desde MVP.
- Efectivo opcional.
- Dashboard remoto para dueño.
- Multi-medio y extensible por adaptadores.
- Confirmación financiera sólo cuando exista fuente autoritativa.
- El modo operativo (`SOLO` / `TEAM`) guía la experiencia; los permisos dependen del
  rol de membresía (`OWNER` / `ADMIN` / `WORKER`). La administración SaaS interna es
  un boundary separado de la administración de cada negocio.

## No objetivos MVP
- ERP completo.
- Inventario farmacéutico avanzado.
- Contabilidad completa.
- SUNAT en v1.
- Open Finance obligatorio para lanzar.
- Microservicios prematuros.
