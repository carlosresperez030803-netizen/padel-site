# Reservas de pádel · reglas del proyecto

Fuente de verdad del producto: `DOCUMENTO_MAESTRO_v1.0.1.md` (carpeta del proyecto en Claude). Los IDs (P45, D-18…) vienen de ahí.

@AGENTS.md

## Principios que no se negocian
- **D-18 · Multicliente.** Un solo código. Cada club es configuración (marca, sedes, canchas, horarios, tarifas, anticipo, plazos, textos de WhatsApp, plan). Nunca `if (club === "...")` en el código.
- **Aislamiento.** Toda tabla con datos de un club lleva `club_id` y RLS activado. Ninguna consulta confía en el cliente para filtrar por club.
- **La base de datos garantiza las reglas críticas.** Cero empalmes con una restricción de exclusión, no con validaciones en JS. Cambios de estado de reserva y pago en funciones SQL transaccionales.
- **Dinero en centavos enteros** (`bigint`), MXN. Horas en `timestamptz`, zona de la sede (America/Merida por defecto).
- **Historial inmutable.** Los pagos no se borran ni se editan: se corrigen con un movimiento nuevo vinculado (P72).
- **Pagos manuales.** Sin Mercado Pago. Recepción valida el comprobante y pulsa «Marcar pago» (P59, P76).
- **Directa no envía mensajes automáticos.** Solo borradores de WhatsApp que recepción envía a mano (D-14, D-17 A).

## Seguridad (habrá auditoría antes de lanzar)
- La llave `service_role` / secreta nunca llega al navegador ni a variables `NEXT_PUBLIC_*`.
- Valida toda entrada con `zod` en el servidor.
- Cada migración que cree una tabla incluye sus políticas RLS y una prueba.

## Comandos
- `npm run dev` · servidor local
- `npm run db:start` · Supabase local (requiere Docker)
- `npm run db:reset` · recrea la base local con migraciones y `seed.sql`
- `npm test` · pruebas
