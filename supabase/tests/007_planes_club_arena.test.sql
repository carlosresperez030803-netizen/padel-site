-- Bloque 7 · Planes Club y Arena: funciones por plan, inventario de equipo, cupo de clases y
-- de torneos, y aislamiento entre clubes de las tablas nuevas.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id, email, aud, role) values
  ('71111111-1111-4111-8111-111111111111', 'owner-ceiba-planes@example.test', 'authenticated', 'authenticated'),
  ('72222222-2222-4222-8222-222222222222', 'owner-norte-planes@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '71111111-1111-4111-8111-111111111111', 'owner'),
  ('00000000-0000-4000-a000-000000000002', '72222222-2222-4222-8222-222222222222', 'owner');

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create temp table ids (k text primary key, id uuid);
create temp table v (k text primary key, t text);
grant all on ids, v to anon, service_role, authenticated;

-- Ceiba en Directa: no hay disponibilidad por cancha ni equipo.
set local role service_role; -- el servidor de la app, en nombre del jugador
select throws_ok($$select * from public.court_availability('00000000-0000-4000-b000-000000000001', '2026-12-30', 90)$$,
  '42501', 'feature_not_in_plan', 'Directa no elige cancha');
reset role;

-- El propietario de Ceiba da de alta una pala (1 pieza) y una clase.
select pg_temp.as_user('71111111-1111-4111-8111-111111111111');
insert into public.equipment_items (club_id, name, price_cents, stock)
  values ('00000000-0000-4000-a000-000000000001', 'Pala', 5000, 1);
reset role;
insert into ids select 'pala', id from public.equipment_items where club_id = '00000000-0000-4000-a000-000000000001' and name = 'Pala';
select pg_temp.as_user('72222222-2222-4222-8222-222222222222');
select is((select count(*) from public.equipment_items where club_id = '00000000-0000-4000-a000-000000000001')::int, 1,
  'otro club ve el catálogo público de equipo');
update public.equipment_items set stock = 99 where club_id = '00000000-0000-4000-a000-000000000001';
reset role;
select is((select stock from public.equipment_items where id = (select id from ids where k = 'pala'))::int, 1,
  'otro club no cambia el inventario de Ceiba');

-- En Directa, confirmar con equipo se rechaza.
create temp table h0 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-30 19:00-06', 90, 'web');
grant all on h0 to anon, service_role, authenticated;
set local role service_role; -- el servidor de la app, en nombre del jugador
select throws_ok(format($$select * from public.submit_hold_with_equipment(%L, %L, 'Ana López', '+529991234567', %L)$$,
  (select hold_id from h0), (select hold_token from h0), json_build_array(json_build_object('item_id', (select id from ids where k = 'pala'), 'quantity', 1))::text),
  '42501', 'feature_not_in_plan', 'Directa no renta equipo');
reset role;
select public.release_hold((select hold_id from h0), (select hold_token from h0));

-- Ceiba sube a Club: elige cancha y renta equipo.
update public.clubs set plan = 'club' where id = '00000000-0000-4000-a000-000000000001';
insert into ids select 'c02', id from public.courts where club_id = '00000000-0000-4000-a000-000000000001' and label = '02';
set local role service_role; -- el servidor de la app, en nombre del jugador
select ok((select count(*) from public.court_availability('00000000-0000-4000-b000-000000000001', '2026-12-30', 90)) > 0,
  'Club ve disponibilidad por cancha');
reset role;
create temp table h1 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-30 19:00-06', 90, 'web', (select id from ids where k = 'c02'));
grant all on h1 to anon, service_role, authenticated;
select is((select court_label from h1), '02', 'el jugador de Club aparta la cancha que eligió');
set local role service_role; -- el servidor de la app, en nombre del jugador
select is((select free from public.hold_equipment((select hold_id from h1), (select hold_token from h1))), 1, 'hay una pala libre');
create temp table f1 as select * from public.submit_hold_with_equipment((select hold_id from h1), (select hold_token from h1), 'Ana López', '+529991234567',
  json_build_array(json_build_object('item_id', (select id from ids where k = 'pala'), 'quantity', 1))::jsonb);
reset role;
insert into ids select 'b1', id from public.bookings where folio = (select folio from f1);
select results_eq(format($$select price_cents, extras_cents, deposit_cents from public.bookings where id = %L$$, (select id from ids where k = 'b1')),
  $$values (50000::bigint, 5000::bigint, 15000::bigint)$$, 'la pala suma al total y no al anticipo ($450 + $50, anticipo $150)');
select results_eq(format($$select name, quantity from public.get_folio_equipment(%L)$$, (select public_token from f1)),
  $$values ('Pala'::text, 1::smallint)$$, 'el folio muestra la pala');

-- Otra cancha a la misma hora: ya no queda pala.
create temp table h2 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-30 20:00-06', 60, 'web');
grant all on h2 to anon, service_role, authenticated;
set local role service_role; -- el servidor de la app, en nombre del jugador
select is((select free from public.hold_equipment((select hold_id from h2), (select hold_token from h2))), 0, 'la pala está rentada en ese horario');
select throws_ok(format($$select * from public.submit_hold_with_equipment(%L, %L, 'Luis Pech', '+529997654321', %L)$$,
  (select hold_id from h2), (select hold_token from h2), json_build_array(json_build_object('item_id', (select id from ids where k = 'pala'), 'quantity', 1))::text),
  'P0001', 'equipment_unavailable', 'no se renta más equipo del que hay');
reset role;
select is((select status::text from public.bookings where id = (select hold_id from h2)), 'hold', 'al fallar el equipo la retención sigue intacta');

-- Clases: cupo y un lugar por persona.
insert into public.classes (club_id, venue_id, title, coach, weekday, starts_at, duration_minutes, capacity, price_cents)
values ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', 'Iniciación', 'Karla', 3, '18:00', 60, 2, 25000);
insert into ids select 'clase', id from public.classes where club_id = '00000000-0000-4000-a000-000000000001';
set local role service_role; -- el servidor de la app, en nombre del jugador
select ok((select count(*) from public.class_sessions('00000000-0000-4000-a000-000000000001', 14)) >= 1, 'hay sesiones próximas de la clase');
insert into v select 'next', session_date::text from public.class_sessions('00000000-0000-4000-a000-000000000001', 14) order by starts_at limit 1;
select ok(public.enroll_class((select id from ids where k = 'clase'), (select t::date from v where k = 'next'), 'Ana López', '+529991234567') like 'C%', 'Ana se inscribe');
select throws_ok(format($$select public.enroll_class(%L, %L, 'Ana López', '+529991234567')$$, (select id from ids where k = 'clase'), (select t from v where k = 'next')),
  'P0001', 'already_enrolled', 'no se inscribe dos veces a la misma sesión');
select lives_ok(format($$select public.enroll_class(%L, %L, 'Luis Pech', '+529997654321')$$, (select id from ids where k = 'clase'), (select t from v where k = 'next')),
  'Luis toma el último lugar');
select throws_ok(format($$select public.enroll_class(%L, %L, 'Sara Puc', '+529990001111')$$, (select id from ids where k = 'clase'), (select t from v where k = 'next')),
  'P0001', 'class_full', 'clase llena');
set local role anon;
select is((select count(*) from public.class_enrollments)::int, 0, 'anónimo no ve inscritos');
reset role;

-- Una clase con cancha fija ocupa esa cancha en la agenda (bloqueos ligados a la clase).
update public.classes set court_id = (select id from ids where k = 'c02') where id = (select id from ids where k = 'clase');
select ok((select count(*) from public.bookings where class_id = (select id from ids where k = 'clase') and status = 'blocked') >= 7,
  'la clase bloquea la cancha 02 las próximas semanas');
insert into v select 'cls_start', min(starts_at)::text from public.bookings where class_id = (select id from ids where k = 'clase') and status = 'blocked';
select throws_ok(format($$select * from public.create_hold(%L, %L, 60, 'web', %L)$$, '00000000-0000-4000-b000-000000000001', (select t from v where k = 'cls_start'), (select id from ids where k = 'c02')),
  'P0001', 'no_court_available', 'nadie aparta la cancha a la hora de la clase');
update public.classes set is_active = false where id = (select id from ids where k = 'clase');
select is((select count(*) from public.bookings where class_id = (select id from ids where k = 'clase') and status = 'blocked')::int, 0,
  'al pausar la clase la cancha se libera');

-- Torneos: solo en Arena.
insert into public.tournaments (club_id, name, starts_on, entry_cents) values ('00000000-0000-4000-a000-000000000001', 'Torneo de prueba', '2027-01-09', 90000);
insert into public.tournament_categories (club_id, tournament_id, name, capacity)
  select club_id, id, '4.ª', 2 from public.tournaments where club_id = '00000000-0000-4000-a000-000000000001';
insert into ids select 'cat', id from public.tournament_categories where club_id = '00000000-0000-4000-a000-000000000001';
set local role service_role; -- el servidor de la app, en nombre del jugador
select throws_ok(format($$select public.register_pair(%L, 'Ana', 'Marisol', '+529991234567')$$, (select id from ids where k = 'cat')),
  '42501', 'feature_not_in_plan', 'Club no inscribe parejas a torneos');
reset role;
update public.clubs set plan = 'arena' where id = '00000000-0000-4000-a000-000000000001';
set local role service_role; -- el servidor de la app, en nombre del jugador
select ok(public.register_pair((select id from ids where k = 'cat'), 'Ana López', 'Marisol Pérez', '+529991234567') like 'T%', 'Arena inscribe una pareja');
select lives_ok(format($$select public.register_pair(%L, 'Luis Pech', 'Iván Sosa', '+529997654321')$$, (select id from ids where k = 'cat')), 'segunda pareja');
select throws_ok(format($$select public.register_pair(%L, 'Sara Puc', 'Nora Balam', '+529990001111')$$, (select id from ids where k = 'cat')),
  'P0001', 'category_full', 'categoría llena');
select results_eq('select capacity, taken from public.tournament_board(''00000000-0000-4000-a000-000000000001'')', $$values (2, 2)$$, 'el tablero muestra el cupo lleno');
reset role;

-- Otro club no ve parejas inscritas ni las marca como pagadas.
select pg_temp.as_user('72222222-2222-4222-8222-222222222222');
select is((select count(*) from public.tournament_entries)::int, 0, 'otro club no ve parejas de Ceiba');
reset role;

select * from finish();
rollback;
