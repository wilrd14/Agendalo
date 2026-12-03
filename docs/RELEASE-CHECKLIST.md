# Checklist de lanzamiento · Agendalo

**Estado: NO-GO.** El lanzamiento y los cambios de dominio están en pausa. Este documento prepara la revisión; no autoriza apuntar el dominio, publicar, tocar la base alojada, enviar correos a clientes ni hacer cobros reales. Antes de cambiar este estado, Williams debe aprobar el dominio y el alcance exactos, la ventana y el responsable del rollback.

**Candidato:** merge `f49182d` (PR #4). Comparación local `origin/master...f49182d`: **0 / 59 commits, 183 archivos**. No es solo el onboarding: incluye portada, panel y reserva pública, disponibilidad por empleado, pagos y recibos, cambios de facturación y pruebas/cierre de cuenta. Aprobar ese conjunto completo o preparar un candidato más pequeño y volver a probarlo. Confirmar qué SHA sirve hoy el alojamiento; `origin/master` no prueba qué versión está desplegada.

## Evidencia ya reunida

- [x] Árbol exacto `f49182d`: **354/354 tests en 35 archivos**, TypeScript, lint de archivos de aplicación modificados y build de producción. ESLint no cubrió las Edge Functions.
- [x] Staging local limpio: 30 migraciones aplicadas y 0029–0031 verificadas, con corrección del orden histórico solo en la copia de prueba. No se ejecutó el cron externo histórico.
- [x] Auth local con Mailpit: altas de Basic y Pro verificadas con correo; paso bloqueado sin aprobación. Resend sintético: recordatorios de 3 y 1 día sin duplicados. Cron local: función protegida respondió 200; sin secreto respondió 401.
- [x] PayPal Sandbox en el árbol sin modificar: activación sin cobro y cancelación verificadas para ambos planes; webhooks firmados verificados para pago completo y depósito.
- [ ] El primer ciclo mensual cobrado no se ha observado. Tampoco se han validado con este checklist las credenciales/planes de live, la entrega real de correo ni el corte de dominio. Mantenerlo como NO-GO hasta cerrar o acordar explícitamente estos puntos.

- [ ] Corrección local propuesta, **aún no integrada ni validada**: al recibir `PAYMENT.SALE.COMPLETED`, el webhook identificaría la suscripción por el ID del acuerdo de facturación, no por el ID de la venta. Consultaría a PayPal para confirmar que el último pago fue positivo y obtener la siguiente fecha de cobro, respetando los límites de los periodos pagados y cancelados. Las ventas de suscripción no se contabilizarían como ingresos de citas. Antes de aprobar: integrar y probar primer pago, reintentos, ciclo cancelado e impacto nulo en los ingresos de reservas.

## 1. Antes de producción

- [ ] Registrar en el ticket el SHA actual del sitio, SHA candidato, artefacto inmutable, referencia del proyecto de Supabase, entorno de PayPal, responsable y hora de decisión. Validar en un entorno aislado con datos de prueba; no reutilizar claves, objetos o clientes de producción.
- [ ] Obtener un backup verificable, con fecha UTC y objetivo de restauración acordado. Incluir PostgreSQL/Auth y por separado los objetos de Storage (`business-assets`), además de inventario de ajustes de Auth, Edge Functions, jobs y proveedores. El backup de BD no incluye los objetos binarios de Storage. Ensayar restauración fuera de producción y registrar el tiempo; no copiar secretos al ticket. [Backups de Supabase](https://supabase.com/docs/guides/platform/backups)
- [ ] Leer el historial del alojamiento/Supabase **sin mutarlo**. Mapear su `version` con timestamp y nombre al SQL y los efectos reales del repositorio; `0025` no es un timestamp. Comprobar también el esquema/DDL y comparar contra el respaldo: ni solo el nombre ni solo la presencia de un campo demuestran que una migración se ejecutó completa. Ante una divergencia no explicada, detenerse y revisarla; no renumerar, no reparar el historial a ciegas ni ejecutar todo el directorio contra la base alojada. [Migraciones de Supabase](https://supabase.com/docs/guides/deployment/database-migrations)
- [ ] Revisar DNS, HTTPS/TLS, dominio canónico y redirecciones finales, sin cambiarlos mientras dure la pausa. El valor de `NEXT_PUBLIC_SITE_URL` debe coincidir con el dominio aprobado. Verificar en Auth el Site URL y las URLs permitidas para `/auth/confirm` y la recuperación de contraseña; probar tanto enlace como login posterior. Las variables `NEXT_PUBLIC_*` requieren un nuevo build si cambian.

## 2. Plan de migración: identificar, reconciliar, ensayar

| Repo | Validación antes de marcarla como lista |
| --- | --- |
| `0025_paypal_requires_conversion_rate` | Es histórica: desactiva PayPal sin tasa válida y exige tasa positiva. `0026_paypal_business_account` reemplaza ese CHECK y permite tasa automática. Si el ledger por timestamps no muestra `0025` pero sus efectos fueron reemplazados por `0026`, documentar el linaje y **no volver a ejecutar `0025` aislada**; podría desactivar comercios legítimos con tasa automática. Solo en una reconstrucción controlada respetar 0025 → 0026. |
| `0029_paypal_booking_confirmation` | Confirmar `complete_paypal_booking` y permisos de ejecución limitados al servidor. Ensayar una captura repetida y retorno/webhook simultáneos: una cita, un recibo y una sesión finalizada. |
| `0030_subscription_activation_gate` | Confirmar que `subscriptions.requires_server_activation` existe y que los checkouts antiguos conservan su tratamiento. El flujo nuevo no activa un plan por el mero retorno del navegador. |
| `0031_paypal_signup_trial` | Aplicar solo después de `0030`, con la base de `0027` (onboarding) y `0028` (cierre) reconciliada. Confirmar tablas privadas de checkouts y recibos de recordatorio, campos de prueba, RPC actualizado y restricciones de creación/borrado directos. Probar que los negocios existentes no quedan bloqueados por la prueba de alta. |

- [ ] El operador anota por fila: versión/timestamp remoto, nombre, SQL comparado, estado (`aplicada`, `pendiente` o `divergente`) y validación. El último nombre observado en el ledger alojado corresponde a 0028 bajo timestamp. Faltan la huella del CHECK histórico de 0025 y el esquema de 0031 en las comprobaciones previas. La ausencia de aquel CHECK no distingue «nunca aplicada» de «reemplazada por 0026»; volver a comprobar 0025 y 0029–0031 antes de aprobar la ejecución. Si faltan prerequisitos, revisar la cadena entera: `0026`, `0027_business_onboarding`, `0028_account_closure` antes de `0029`, `0030`, `0031`. Un proyecto limpio requiere el esquema inicial antes de las extensiones posteriores; no confíes en orden lexicográfico de archivos heredados.
- [ ] Ensayar con una copia desechable, primero preflight (RLS, funciones, constraints, duplicados y conteos), luego SQL, validación funcional y compatibilidad con el artefacto anterior. Preferir remediación hacia adelante. En producción, con la ventana aprobada: backup confirmado → aplicar únicamente los SQL reconciliados y pendientes → comprobar estado → publicar artefacto y función Edge compatibles → smoke test → habilitar tráfico autorizado.

## 3. PayPal, correo y tareas programadas

### PayPal

- [ ] Separar **suscripción a Agendalo** (Basic o Pro) de **pagos de reservas** (solo Pro habilitado y PayPal receptor configurado). No usar una prueba genérica ni una selección del plan como si fuera derecho de cobro. Confirmar el destinatario de cada orden; una cuenta comercial debe poder recibir pagos con la integración de la plataforma.
- [ ] En la app **live** correcta, verificar que `PAYPAL_ENV`, `NEXT_PUBLIC_PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` y los cuatro IDs apuntan a ese mismo ambiente: `PAYPAL_PLAN_BASIC_ID`, `PAYPAL_PLAN_PRO_ID`, `PAYPAL_TRIAL_BASIC_ID`, `PAYPAL_TRIAL_PRO_ID`. Confirmar Basic US$85/mes y Pro US$170/mes; los dos IDs de prueba deben tener 14 días a US$0, sin cargo inicial y luego el ciclo mensual correspondiente. No recrear planes ya válidos; no ejecutar el generador en live sin autorización explícita.
- [ ] Registrar/verificar webhook HTTPS en `/api/billing/webhook` y `PAYPAL_WEBHOOK_ID` de esa app. Confirmar recepción y firma de `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.SALE.COMPLETED`, y `BILLING.SUBSCRIPTION.{ACTIVATED,CANCELLED,SUSPENDED,EXPIRED}` según el código actual. Probar firma inválida, evento duplicado, un retorno sin webhook y un webhook sin retorno. Revisar URLs de retorno/cancelación de alta, facturación y checkout de reserva. [Webhooks de PayPal](https://developer.paypal.com/api/rest/webhooks/)
- [ ] Sandbox no valida el vendedor de live, los planes live ni su webhook. Si se decide un micropago real, acordar antes el monto, las cuentas propias autorizadas y cómo conciliar/cancelar; este checklist no lo ejecuta.

### Resend, Auth y cron

- [ ] En Resend, verificar DNS y dominio remitente autorizado; configurar `RESEND_API_KEY`, `EMAIL_FROM` y `EMAIL_INTERNAL_SECRET` en el runtime de la app según `.env.example`. Verificar aparte el proveedor o SMTP de **Supabase Auth** y las plantillas de alta/reset; un correo transaccional entregado no prueba que Auth esté configurado. Usar un buzón de prueba controlado. [Dominios de Resend](https://resend.com/docs/dashboard/domains/introduction)
- [ ] Desplegar la Edge Function `appointment-reminders` del mismo candidato. Revisar en Supabase `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `SITE_URL`, `CRON_SECRET`; Twilio solo si se anuncia SMS. Asegurar que el cron apunta a la función **del entorno correcto** y autentica con `x-cron-secret`. La migración antigua `0006` tiene parámetros fijos y contiene una credencial versionada: tratarla como expuesta, rotarla y configurar la referencia desde Vault/secrets; nunca pegar ni reutilizar su valor.
- [ ] Verificar HTTP 2xx del job, registros y frecuencia (al menos diaria; preferir horaria si se necesita reintento en las ventanas). Probar cita y recordatorios de prueba a 3 y 1 día: deduplicación por `trial_reminder_receipts`, reintentos e inexistencia de envíos a clientes reales. Validar tasa automática USD/DOP desde Divisa.do y ausencia de PayPal si no hay tasa operativa válida.

## 4. Aceptación y monitoreo

| Flujo en staging / piloto controlado | Evidencia de aceptación |
| --- | --- |
| Registro y alta Basic / Pro | Correo verificado → plan → aprobación PayPal de prueba → negocio, empleados, servicios, cobros y transferencias. Basic máximo 1 empleado; Pro máximo 5; Basic no ofrece ni puede cobrar PayPal. Abandonar, cancelar o reintentar no deja cobro ni negocio parcial. Revisar móvil y escritorio. |
| Suscripción | Un único vínculo PayPal por intento válido; 14 días y siguiente fecha/monto correctos. Cancelación impide próximo cobro y no eleva permisos. Cambiar/volver de PayPal no duplica suscripciones. |
| Reservas | Confirmar enlace público, disponibilidad por empleado, solapes, hora local, pago manual/transferencia y PayPal Pro, depósito si aplica, correo y cancelación. Registros antiguos y nueva cuenta aislados entre negocios. |
| Cierre de cuenta | Solo con cuenta desechable y contraseña/confirmación explícita. Simular fallo de cancelación: conserva la cuenta. Caso exitoso: quita acceso y datos propios esperados sin alterar otro negocio; no probar con una cuenta de cliente. |
| Operación | `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm test` y `npm run build` en el SHA exacto; adjuntar salida con fecha y anotar exclusiones. Health smoke de landing, login, dashboard, facturación, reserva, webhook y función; alertas/dueño asignados. |

- [ ] Tras el cambio autorizado, observar primeras 2 horas y revisar a 24 h: errores 5xx de Auth/onboarding/checkout, respuestas de webhook, cobros huérfanos/duplicados, fallos de correo y ejecución de cron. Un cobro incorrecto/duplicado, pérdida de acceso o datos, mezcla de entornos o falla de reserva reproducible exige detener el tráfico nuevo y activar el plan de incidente.
- [ ] **GO** solo con aprobación explícita, backups/restauración ensayados, ledger reconciliado, aceptación sin fallos críticos y verificación de integraciones para la fase concreta. **NO-GO** si cualquiera falta. Pendiente no equivale a fallido, pero no permite publicar.

## 5. Rollback sin perder reservas ni cobros

1. Pausar nuevas altas/cobros o aislar el tráfico afectado con el mecanismo **aprobado y probado**; mantener un receptor de webhooks compatible y conservar colas/eventos para conciliación. Guardar evidencia mínima sin claves ni datos personales en el ticket.
2. Reapuntar al artefacto anterior solo si se verificó que funciona con el esquema nuevo y no deshace las barreras de activación/cobro. Preferir mantener las migraciones aditivas o sacar un hotfix; no borrar columnas, tablas, recibos, restaurar el snapshot encima ni retroceder el ledger por defecto.
3. Conciliar manualmente con identificadores de PayPal y registros de Supabase: eventos reintentados, reservas pagadas, suscripciones activas y montos. Volver a un build anterior no cancela ni devuelve pagos; esos son cambios externos que requieren un procedimiento y autorización propios. Si la restauración de BD fuera inevitable, abrir una instancia aparte, medir las escrituras posteriores (reservas/pagos y cambios de Auth/Storage) y exigir aprobación antes del cambio de datos.

### Seguimiento del primer cobro automático (Sandbox)

- Basic y Pro volvieron a pasar la autorización y activación, sin cargo inicial. El primer cargo ficticio quedó programado por PayPal para el 18 de diciembre de 2026 a las 6:00 a. m. de Santo Domingo. El seguimiento consultará el historial de transacciones, monto y fecha, sin hacer cargos manuales.
- La corrección del webhook se verificó con fixtures de renovación: asociación por acuerdo, evento repetido, ciclo de importe cero, cancelación y retraso de consistencia del proveedor. Falta observar el evento real del primer cobro; una prueba controlada no sustituye una entrega real del proveedor.

### Parche de seguridad aprobado para staging local

- No reaplicar la restricción de 0025 si ya existe 0026: esta última reemplazó la tasa manual obligatoria. Comprobar el historial y la restricción vigente antes de migrar.
- 0006 quedó como no-op para instalaciones futuras. La credencial histórica sigue en el historial de Git: retirar el literal del archivo no la rota. Con autorización de producción, generar una credencial nueva de alta entropía, mantenerla fuera del repositorio, cargarla en Vault y como CRON_SECRET de la Edge Function, y configurar el trabajo con supabase/ops/configure_reminders_cron.sql. La función exige POST y valida la credencial nueva. El job usa esta credencial interna (no un JWT de usuario): configurar solo este endpoint con verify_jwt desactivado al desplegar y comprobar que no acepte ninguna solicitud sin x-cron-secret; mantener el resto de funciones con sus controles propios. Verificar solo un trabajo activo, una ejecución y entrega controlada. No usar correo real durante las pruebas sin aprobación.
- Configurar RATE_LIMIT_TRUSTED_IP_HEADER solo si el proxy seleccionado sobrescribe esa cabecera y el origen no acepta tráfico directo, y RATE_LIMIT_KEY_SECRET con un valor fuerte. Sin esta configuración las rutas protegidas comparten un cupo conservador por ruta; no lanzar así. Confirmar también la configuración de Auth alojado, HSTS en el hosting y una prueba controlada de restauración.

- Antes de una futura publicación, con aprobación, coordinar la versión de los lectores nuevos con las migraciones de aislamiento y rate limit. No cerrar los permisos de la base mientras se sirve la versión antigua de reservas, ni abrir tráfico a la nueva versión antes de aplicar el RPC del limitador. Usar ventana de mantenimiento y verificar los flujos antes de reabrir.
- Las restricciones de coherencia entre negocios protegen relaciones nuevas. Quedan como NOT VALID para no modificar filas históricas automáticamente: revisar el recuento de inconsistencias, resolverlas con aprobación y validar las restricciones tras la reconciliación.
- Invitados y pagos PayPal ya no escriben el teléfono del perfil global. Todavía se debe separar el contacto que se escribe en una reserva de invitado de la cuenta autenticada, usar contactos por reserva, y revisar el historial previo sin reasignar personas por un email sin verificar. Esta brecha residual bloquea la salida pública.
