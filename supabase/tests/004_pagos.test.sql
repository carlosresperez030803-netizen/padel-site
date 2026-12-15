-- Bloque 4 · Marcar pago (P59), Confirmada (P46), Deshacer y Corregir (P72), En revisión (P73).
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Aislamiento de la prueba: si alguien cerró el corte de hoy en la base local, se quita
-- dentro de esta transacción (se revierte al final).
alter table public.cash_close_lines disable trigger cash_close_lines_no_update;
alter table public.cash_closes disable trigger cash_closes_no_update;
delete from public.cash_close_lines;
delete from public.cash_closes;
alter table public.cash_close_lines enable trigger cash_close_lines_no_update;
alter table public.cash_closes enable trigger cash_closes_no_update;

insert into auth.users (id, email, aud, role) values
  ('22222222-2222-4222-8222-222222222222', 'recepcion-ceiba@example.test', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'recepcion2-ceiba@example.test', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'owner-norte@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '22222222-2222-4222-8222-222222222222', 'reception'),
  ('00000000-0000-4000-a000-000000000001', '44444444-4444-4444-8444-444444444444', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '33333333-3333-4333-8333-333333333333', 'owner');

-- Un jugador aparta la cancha 03 el lunes 21 a las 19:00 ($450, anticipo $150).
create temp table h as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
create temp table f as select * from public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana López', '+529991234567');
create temp table ids (k text primary key, id uuid);
grant all on h, f, ids to anon, service_role, authenticated;
insert into ids select 'booking', id from public.bookings where folio = (select folio from f);

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create function pg_temp.folio() returns table (status text, payment_status text, paid bigint) language sql as $$
  select status::text, payment_status::text, paid_cents from public.get_folio((select public_token from f));
$$;

-- Otro club no puede registrar pagos en Ceiba.
select pg_temp.as_user('33333333-3333-4333-8333-333333333333');
select throws_ok(format('select public.record_payment(%L, 15000, %L, %L)', (select id from ids where k = 'booking'), 'transfer', gen_random_uuid()),
  'P0002', 'booking_not_found', 'otro club no registra pagos aquí');
select is((select count(*) from public.payments where club_id = '00000000-0000-4000-a000-000000000001')::int, 0, 'otro club no ve pagos de Ceiba');
reset role;

-- Anónimo no puede ni llamar la función.
set local role anon;
select throws_ok(format('select public.record_payment(%L, 15000, %L, %L)', (select id from ids where k = 'booking'), 'transfer', gen_random_uuid()),
  '42501', null, 'anónimo no registra pagos');
reset role;

-- Recepción marca $150 por transferencia → Confirmada + Anticipo recibido (P46).
select pg_temp.as_user('22222222-2222-4222-8222-222222222222');
create temp table k as select gen_random_uuid() as key;
insert into ids select 'p1', public.record_payment((select id from ids where k = 'booking'), 15000, 'transfer', (select key from k));
reset role;
select results_eq('select * from pg_temp.folio()', $$values ('confirmed', 'deposit_received', 15000::bigint)$$,
  'el folio pasa a Confirmada con anticipo recibido');

-- Doble toque con la misma clave: un solo ingreso.
select pg_temp.as_user('22222222-2222-4222-8222-222222222222');
select is(public.record_payment((select id from ids where k = 'booking'), 15000, 'transfer', (select key from k)),
  (select id from ids where k = 'p1'), 'doble toque devuelve el mismo movimiento');
select is((select sum(amount_cents) from public.payments where booking_id = (select id from ids where k = 'booking'))::bigint, 15000::bigint, 'un solo ingreso de $150');

-- Nadie edita ni borra pagos.
select throws_ok('update public.payments set amount_cents = 1', '42501', null, 'no se puede editar un pago');
select throws_ok('delete from public.payments', '42501', null, 'no se puede borrar un pago');

-- Deshacer (mismo operador, dentro del plazo): vuelve a Apartada con su plazo original.
insert into ids select 'u1', public.reverse_payment((select id from ids where k = 'p1'));
select is((select kind::text from public.payments where id = (select id from ids where k = 'u1')), 'undo', 'deshacer sin motivo');
reset role;
select results_eq('select * from pg_temp.folio()', $$values ('reserved', 'pending', 0::bigint)$$,
  'deshacer regresa a Apartada y Pendiente');
select is((select count(*) from public.payments where booking_id = (select id from ids where k = 'booking'))::int, 2, 'el historial conserva ambos movimientos');

select pg_temp.as_user('22222222-2222-4222-8222-222222222222');
select throws_ok(format('select public.reverse_payment(%L)', (select id from ids where k = 'p1')),
  'P0001', 'already_reversed', 'un pago se anula una sola vez');

-- Pago parcial de $100: sigue Apartada (P67).
insert into ids select 'p2', public.record_payment((select id from ids where k = 'booking'), 10000, 'cash', gen_random_uuid());
reset role;
select results_eq('select * from pg_temp.folio()', $$values ('reserved', 'pending', 10000::bigint)$$,
  'anticipo parcial: sigue Apartada');

-- Completa con $350 → Liquidado y Confirmada.
select pg_temp.as_user('22222222-2222-4222-8222-222222222222');
insert into ids select 'p3', public.record_payment((select id from ids where k = 'booking'), 35000, 'cash', gen_random_uuid());
reset role;
select results_eq('select * from pg_temp.folio()', $$values ('confirmed', 'paid', 45000::bigint)$$,
  '$450 en total: Confirmada y Liquidado');

-- Otra persona de recepción (o fuera de plazo) necesita motivo: Corregir.
select pg_temp.as_user('44444444-4444-4444-8444-444444444444');
select throws_ok(format('select public.reverse_payment(%L)', (select id from ids where k = 'p3')),
  '22023', 'reason_required', 'corregir pide motivo');
insert into ids select 'c3', public.reverse_payment((select id from ids where k = 'p3'), 'Se capturó en la reserva equivocada');
select is((select kind::text from public.payments where id = (select id from ids where k = 'c3')), 'correction', 'queda como corrección con motivo');
reset role;
select results_eq('select * from pg_temp.folio()', $$values ('reserved', 'pending', 10000::bigint)$$,
  'tras corregir los $350 queda el anticipo parcial');

-- P73: se corrige el único anticipo después del plazo → En revisión, la cancha no se libera.
select pg_temp.as_user('22222222-2222-4222-8222-222222222222');
insert into ids select 'p4', public.record_payment((select id from ids where k = 'booking'), 5000, 'transfer', gen_random_uuid());
reset role;
select is((select status from pg_temp.folio()), 'confirmed', 'con $150 vuelve a Confirmada');
update public.bookings set deposit_due_at = now() - interval '1 minute' where id = (select id from ids where k = 'booking');
select pg_temp.as_user('44444444-4444-4444-8444-444444444444');
select lives_ok(format('select public.reverse_payment(%L, %L)', (select id from ids where k = 'p4'), 'Transferencia no llegó'),
  'se corrige el pago fuera de plazo');
reset role;
select results_eq('select status, payment_status from pg_temp.folio()', $$values ('in_review', 'to_review')$$,
  'pasa a En revisión y Por revisar (P73)');
select is((select count(*) from public.bookings where folio = (select folio from f) and status = 'in_review')::int, 1,
  'la cancha sigue ocupada por la reserva en revisión');

select * from finish();
rollback;
