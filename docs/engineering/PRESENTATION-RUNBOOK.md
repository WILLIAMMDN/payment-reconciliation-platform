# Presentación de Qadra para Grabados en Metal H&G

El negocio de demostración local es **Grabados en Metal H&G**, nombre confirmado
en el proyecto `HYG.Grabados`. Qadra muestra su flujo de ventas, cobros,
comprobantes, conciliación y caja. Las cotizaciones, pedidos, grabado e
inventario pertenecen a la aplicación HYG separada; no forman parte de este
recorrido de Qadra. La beta pública usa autenticación e infraestructura reales;
verificarla por separado antes de elegirla para la presentación.

## Iniciar la aplicación local

Desde la raíz del repositorio, en PowerShell:

```powershell
docker compose up -d postgres redis minio
uv run --package recon-api alembic -c apps/api/alembic.ini upgrade head
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 start-api
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 start-web
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 status
```

Abrir `http://localhost:4200/dashboard`. El entorno de desarrollo usa su
identidad local configurada. Con una base limpia, completar el alta del negocio
si aparece; usar **Grabados en Metal H&G**. Confirmar que la barra lateral
muestra ese nombre y que `http://127.0.0.1:8000/ready` devuelve
`"database":"available"`. Los registros de procesos quedan en `.qadra-dev/`
(ignorado por Git). El seed no cambia el nombre de un negocio ya existente;
si se reutiliza una base antigua, cambiar únicamente el negocio de demostración
desde **Configuración > Negocio**.

## Recorrido sugerido (12–15 minutos)

1. **Inicio:** presentar a H&G y explicar por separado ventas, efectivo físico
   y pagos digitales registrados. Un panel vacío antes de la primera venta es
   válido.
2. **Caja:** abrir un turno con el importe inicial efectivamente declarado para
   la demostración. Esto habilita ventas y cobros.
3. **Nueva venta:** registrar una venta de ejemplo de un trabajo de grabado;
   en **Nota o Descripción** usar «Placa grabada personalizada» o «Medalla de
   bronce». El catálogo HYG contiene categorías como medallas, pines y placas.
   Elegir un importe de demostración explícito, sin presentarlo como precio real
   de H&G. Mostrar la venta en **Ventas** y el cobro en **Pagos**.
4. **Comprobante digital:** si se usa un cobro digital y el almacenamiento/OCR
   local está disponible, mostrar captura y revisión del comprobante. El
   análisis del comprobante no confirma la recepción de fondos bancarios.
5. **Caja y cierre:** mostrar el efectivo esperado y el flujo de cierre. Usar
   el recuento físico real de la demo; la API calcula cualquier diferencia.
6. **Ventas POS y Reportes:** mostrar la conexión/importación POS. Reportes
   enlaza las vistas operativas disponibles e identifica los reportes históricos
   pendientes.

Usar únicamente el negocio local de demostración para registros financieros
simulados. El producto conserva los registros y su auditoría; no los borra
silenciosamente después de la presentación.

## Verificaciones previas

```powershell
pnpm check
uv run --package recon-api pytest apps/api/tests -m "not integration" -q
$env:RUN_DATABASE_INTEGRATION_TESTS = '1'
uv run --package recon-api pytest apps/api/tests/integration -m integration -q
Remove-Item Env:RUN_DATABASE_INTEGRATION_TESTS
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 smoke-live
```

El smoke público comprueba web, API, protección de rutas y gateway Supabase sin
crear registros financieros. Tiene tiempos de espera para detectar proveedores
no disponibles. Usar la beta pública solo si pasan las comprobaciones y una
cuenta de prueba real completa el flujo autenticado previsto.
