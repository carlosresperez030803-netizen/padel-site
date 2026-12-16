-- Bloque 9 · Turnos fijos (P14) y su solicitud en línea con aprobación (P49).
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, email, aud, role) values
  ('91111111-1111-4111-8111-111111111111', 'owner-ceiba-fijos@example.test', 'authenticated', 'authenticated'),
  ('92222222-2222-4222-8222-222222222222', 'owner-norte-fijos@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '91111111-1111-4111-8111-111111111111', 'owner'),
  ('00000000-0000-4000-a000-000000000002', '92222222-2222-4222-8222-222222222222', 'owner');

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create temp table ids (k text primary key, id uuid);
create temp table r (k text primary key, conflicts date[], code text);
grant all on ids, r to anon, service_role, authenticated;
insert into ids select 'c01', id from public.courts where club_id = '00000000-0000-4000-a000-000000000001' and label = '01';
insert into ids select 'c02', id from public.courts where club_id = '00000000-0000-4000-a000-000000000001' and label = '02';

-- Una reserva suelta el próximo martes a las 20:00 en la cancha 01 (para provocar un choque).
create temp table nx as select ((now() at time zone 'America/Merida')::date + ((2 - extract(dow from now() at time zone 'America/Merida')::int + 7) % 7 + 7)) as d;
grant all on nx to anon, service_role, authenticated;
create temp table h as select * from public.create_hold('00000000-0000-4000-b000-000000000001',
  ((select d from nx) + time '20:00') at time zone 'America/Merida', 90, 'web', null);
grant all on h to anon, service_role, authenticated;
select public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana Suelta', '+529991110000');

-- Recepción de Ceiba (Directa) captura un turno fijo: martes 20:00 en la 01, cada semana.
select pg_temp.as_user('91111111-1111-4111-8111-111111111111');
insert into r select 'fijo', conflicts, null from public.create_fixed_slot((select id from ids where k = 'c01'), 2, '20:00', 90, 'Luis Fijo', '+529992220000');
reset role;
insert into ids select 'fijo', id from public.fixed_slots where player_name = 'Luis Fijo';
select ok((select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'fijo') and status = 'confirmed') >= 6,
  'un turno fijo crea varias fechas confirmadas');
select ok((select (select d from nx) = any (conflicts) from r where k = 'fijo'), 'la fecha ocupada se informa como choque');
select is((select player_name from public.bookings where status = 'reserved' and player_name = 'Ana Suelta'), 'Ana Suelta',
  'el turno fijo no desplaza la reserva suelta');
select is((select count(distinct folio) from public.bookings where fixed_slot_id = (select id from ids where k = 'fijo'))::int,
  (select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'fijo'))::int, 'cada fecha tiene su folio');
select is((select max(price_cents) from public.bookings where fixed_slot_id = (select id from ids where k = 'fijo'))::int, 45000,
  'cada fecha cobra la tarifa del horario');

-- Otro club no ve ni pausa el turno de Ceiba.
select pg_temp.as_user('92222222-2222-4222-8222-222222222222');
select is((select count(*) from public.fixed_slots where club_id = '00000000-0000-4000-a000-000000000001')::int, 0, 'otro club no ve los turnos fijos');
select throws_ok(format($$select public.set_fixed_slot_status(%L, 'paused')$$, (select id from ids where k = 'fijo')),
  'P0002', 'fixed_slot_not_found', 'otro club no pausa el turno');
reset role;

-- Pausar libera las fechas futuras; reanudar las recrea.
select pg_temp.as_user('91111111-1111-4111-8111-111111111111');
select public.set_fixed_slot_status((select id from ids where k = 'fijo'), 'paused');
reset role;
select is((select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'fijo') and status = 'confirmed')::int, 0,
  'pausar cancela las fechas futuras');
select pg_temp.as_user('91111111-1111-4111-8111-111111111111');
select public.set_fixed_slot_status((select id from ids where k = 'fijo'), 'active');
reset role;
select ok((select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'fijo') and status = 'confirmed') >= 6,
  'reanudar vuelve a crear las fechas');

-- En Directa no se piden turnos en línea.
set local role service_role;
select throws_ok($$select * from public.request_fixed_slot('00000000-0000-4000-b000-000000000001', 2, '20:00', 90, 'Pepe Web', '+529993330000')$$,
  '42501', 'feature_not_in_plan', 'Directa no recibe solicitudes en línea');
reset role;

-- En Club, la solicitud no ocupa cancha hasta aprobarse.
update public.clubs set plan = 'club' where id = '00000000-0000-4000-a000-000000000001';
set local role service_role;
insert into r select 'sol', null, code from public.request_fixed_slot('00000000-0000-4000-b000-000000000001', 2, '20:00', 90, 'Pepe Web', '+529993330000', 'Somos cuatro');
reset role;
insert into ids select 'sol', id from public.fixed_slots where player_name = 'Pepe Web';
select is((select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'sol'))::int, 0, 'la solicitud no ocupa cancha');
set local role anon;
select throws_ok($$select * from public.request_fixed_slot('00000000-0000-4000-b000-000000000001', 2, '20:00', 90, 'Bot', '+529990000000')$$,
  '42501', null, 'anon no pide turnos directo: pasa por el servidor con límite');
reset role;
set local role service_role;
select lives_ok($$select * from public.request_fixed_slot('00000000-0000-4000-b000-000000000001', 3, '20:00', 90, 'Pepe Web', '+529993330000')$$, 'segunda solicitud del mismo celular');
select throws_ok($$select * from public.request_fixed_slot('00000000-0000-4000-b000-000000000001', 4, '20:00', 90, 'Pepe Web', '+529993330000')$$,
  'P0001', 'too_many_requests', 'máximo dos solicitudes pendientes por celular');
select throws_ok($$select * from public.request_fixed_slot('00000000-0000-4000-b000-000000000001', 2, '03:00', 90, 'Pepe Web', '+529994440000')$$,
  '22023', 'outside_opening_hours', 'no se pide fuera de horario');
reset role;

-- Aprobar sin elegir cancha: toma la más libre (la 01 está ocupada por Luis los martes).
select pg_temp.as_user('91111111-1111-4111-8111-111111111111');
select is((select court_label from public.decide_fixed_slot((select id from ids where k = 'sol'), true)), '02', 'aprobar asigna la cancha más libre');
reset role;
select ok((select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'sol') and status = 'confirmed') >= 6,
  'al aprobar se crean las fechas');
select pg_temp.as_user('91111111-1111-4111-8111-111111111111');
select throws_ok(format($$select * from public.decide_fixed_slot(%L, false)$$, (select id from ids where k = 'sol')),
  'P0001', 'already_decided', 'una solicitud se decide una sola vez');
reset role;

-- Terminar un turno aprobado que aún no empieza libera sus fechas.
select pg_temp.as_user('91111111-1111-4111-8111-111111111111');
select lives_ok(format($$select public.set_fixed_slot_status(%L, 'ended')$$, (select id from ids where k = 'sol')), 'se puede terminar un turno que aún no empieza');
reset role;
select is((select count(*) from public.bookings where fixed_slot_id = (select id from ids where k = 'sol') and status = 'confirmed')::int, 0,
  'terminar cancela sus fechas futuras');

select * from finish();
rollback;
