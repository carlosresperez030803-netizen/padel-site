-- Bloque 6 · Nuevo estado para la ocupación de una cancha sin reserva (mantenimiento, lluvia, evento).
-- Va en su propia migración: Postgres no deja usar un valor nuevo de un enum en la misma transacción.
alter type public.booking_status add value if not exists 'blocked' before 'released';
