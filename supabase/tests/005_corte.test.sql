-- Bloque 5 · Corte del día (P58, P68, P76) y corrección tras el corte (P72).
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- Aislamiento de la prueba: si alguien cerró el corte de hoy en la base local, se quita
-- dentro de esta transacción (se revierte al final).
alter table public.cash_close_lines disable trigger cash_close_lines_no_update;
alter table public.cash_closes disable trigger cash_closes_no_update;
delete from public.cash_close_lines;
delete from public.cash_closes;
alter table public.cash_close_lines enable trigger cash_close_lines_no_update;
alter table public.cash_closes enable trigger cash_closes_no_update;

insert into auth.users (id, email, aud, role) values
  ('52222222-2222-4222-8222-222222222222', 'recepcion-corte@example.test', 'authenticated', 'authenticated'),
  ('51111111-1111-4111-8111-111111111111', 'owner-corte@example.test', 'authenticated', 'authenticated'),
  ('53333333-3333-4333-8333-333333333333', 'owner-norte-corte@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '52222222-2222-4222-8222-222222222222', 'reception'),
  ('00000000-0000-4000-a000-000000000001', '51111111-1111-4111-8111-111111111111', 'owner'),
  ('00000000-0000-4000-a000-000000000002', '53333333-3333-4333-8333-333333333333', 'owner');

-- Un club sin movimientos previos para que las sumas sean exactas: se usa la demo de Ceiba,
-- y el día del corte es «hoy» en Mérida (now() es fijo dentro de la transacción).
create temp table d as select (now() at time zone 'America/Merida')::date as today;
create temp table ids (k text primary key, id uuid);
grant all on d, ids to anon, service_role, authenticated;

-- Folio de $450 con anticipo de $150 (ejemplo de P68). Se aparta un día futuro.
create temp table h as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-28 19:00-06', 90);
create temp table f as select * from public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana López', '+529991234567');
grant all on h, f to anon, service_role, authenticated;
insert into ids select 'booking', id from public.bookings where folio = (select folio from f);

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
-- Lo de hoy en Ceiba antes de esta prueba (otras pruebas o datos manuales del día).
create temp table base as
  select method, deposit_cents, balance_cents from private.day_movements('00000000-0000-4000-a000-000000000001', (select today from d));
grant all on base to anon, service_role, authenticated;
create function pg_temp.day() returns table (method text, deposit bigint, balance bigint) language sql as $$
  select g.method::text, g.deposit_cents - b.deposit_cents, g.balance_cents - b.balance_cents
  from public.get_cash_day('00000000-0000-4000-a000-000000000001', (select today from d)) g
  join base b on b.method = g.method order by g.method;
$$;

-- $150 por transferencia (anticipo) y $300 en efectivo (saldo).
select pg_temp.as_user('52222222-2222-4222-8222-222222222222');
insert into ids select 'p1', public.record_payment((select id from ids where k = 'booking'), 15000, 'transfer', gen_random_uuid());
insert into ids select 'p2', public.record_payment((select id from ids where k = 'booking'), 30000, 'cash', gen_random_uuid());
select results_eq('select * from pg_temp.day()',
  $$values ('transfer', 15000::bigint, 0::bigint), ('cash', 0::bigint, 30000::bigint), ('card', 0::bigint, 0::bigint)$$,
  'el corte separa anticipo y saldo por forma de pago');

-- Un pago deshecho se compensa en el mismo día.
insert into ids select 'p3', public.record_payment((select id from ids where k = 'booking'), 5000, 'card', gen_random_uuid());
select lives_ok(format('select public.reverse_payment(%L)', (select id from ids where k = 'p3')), 'recepción deshace un cobro en terminal');
select results_eq($$select deposit + balance from pg_temp.day() where method = 'card'$$, $$values (0::bigint)$$,
  'el cobro deshecho no suma al corte');
reset role;

-- Otro club no ve ni cierra este corte.
select pg_temp.as_user('53333333-3333-4333-8333-333333333333');
select throws_ok(format($$select * from public.get_cash_day('00000000-0000-4000-a000-000000000001', %L)$$, (select today from d)),
  'P0002', 'club_not_found', 'otro club no ve el corte');
select throws_ok(format($$select public.close_cash_day('00000000-0000-4000-a000-000000000001', %L, '{"cash":0,"card":0}')$$, (select today from d)),
  'P0002', 'club_not_found', 'otro club no cierra el corte');
reset role;

set local role anon;
select throws_ok(format($$select * from public.get_cash_day('00000000-0000-4000-a000-000000000001', %L)$$, (select today from d)),
  '42501', null, 'anónimo no ve el corte');
reset role;

-- Cierre: efectivo declarado $280 contra $300 → diferencia sin nota no se permite (P58).
select pg_temp.as_user('52222222-2222-4222-8222-222222222222');
create temp table decl as
  select jsonb_build_object(
    'cash', (select deposit + balance from pg_temp.day() where method = 'cash') + (select deposit_cents + balance_cents from base where method = 'cash') - 2000,
    'card', (select deposit_cents + balance_cents from base where method = 'card') + 0,
    'transfer', null
  ) as j;
select throws_ok(format($$select public.close_cash_day('00000000-0000-4000-a000-000000000001', %L, %L)$$, (select today from d), (select j from decl)),
  '22023', 'difference_note_required', 'una diferencia sin nota no deja cerrar');
select throws_ok(format($$select public.close_cash_day('00000000-0000-4000-a000-000000000001', %L, '{}')$$, (select today from d)),
  '22023', 'declared_required', 'efectivo y terminal deben declararse');
select throws_ok(format($$select public.close_cash_day('00000000-0000-4000-a000-000000000001', %L, '{"cash":0,"card":0}')$$, (select today from d) + 1),
  '22023', 'future_day', 'no se cierra un día futuro');
insert into ids select 'close', public.close_cash_day('00000000-0000-4000-a000-000000000001', (select today from d), (select j from decl),
  '{"cash":"Faltan $20, se revisa el cajón"}');
select results_eq(
  $$select declared_cents - expected_cents, note from public.cash_close_lines where close_id = (select id from ids where k = 'close') and method = 'cash'$$,
  $$values (-2000::bigint, 'Faltan $20, se revisa el cajón'::text)$$,
  'el corte guarda la diferencia de −$20 y su nota');
select results_eq(
  $$select declared_cents from public.cash_close_lines where close_id = (select id from ids where k = 'close') and method = 'transfer'$$,
  $$values (null::bigint)$$, 'la transferencia queda pendiente de verificar (P76)');
select results_eq('select status::text, payment_status::text from public.bookings where id = (select id from ids where k = ''booking'')',
  $$values ('confirmed', 'paid')$$, 'la diferencia no se carga al jugador: el folio sigue liquidado');
select throws_ok(format($$select public.close_cash_day('00000000-0000-4000-a000-000000000001', %L, '{"cash":0,"card":0}')$$, (select today from d)),
  'P0001', 'day_already_closed', 'un solo corte por día');
select throws_ok('update public.cash_closes set note = null', '42501', null, 'el corte no se edita');
select throws_ok('delete from public.cash_close_lines', '42501', null, 'las líneas del corte no se borran');

-- P72: tras el corte, recepción no corrige; el propietario sí.
select throws_ok(format('select public.reverse_payment(%L, %L)', (select id from ids where k = 'p2'), 'Cobro duplicado'),
  '42501', 'owner_authorization_required', 'recepción no corrige un pago de un día cerrado');
reset role;
select pg_temp.as_user('51111111-1111-4111-8111-111111111111');
select lives_ok(format('select public.reverse_payment(%L, %L)', (select id from ids where k = 'p2'), 'Cobro duplicado'),
  'el propietario autoriza la corrección');
select results_eq(
  $$select expected_cents - closed_expected_cents from public.get_cash_day('00000000-0000-4000-a000-000000000001', (select today from d)) where method = 'cash'$$,
  $$values (-30000::bigint)$$, 'la corrección aparece como movimiento posterior al corte; la foto del corte no cambia');
reset role;

select * from finish();
rollback;
