-- Bloque 15 · Altas y bajas de parejas del torneo desde el panel.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email, aud, role) values
  ('97777777-7777-4777-8777-777777777777', 'recep-ceiba-parejas@example.test', 'authenticated', 'authenticated'),
  ('98888888-8888-4888-8888-888888888888', 'owner-norte-parejas@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '97777777-7777-4777-8777-777777777777', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '98888888-8888-4888-8888-888888888888', 'owner');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

update public.clubs set plan = 'arena' where id = '00000000-0000-4000-a000-000000000001';
insert into public.tournaments (club_id, name, starts_on, entry_cents, registration_open)
  values ('00000000-0000-4000-a000-000000000001', 'Copa parejas', current_date + 3, 0, false);
insert into public.tournament_categories (club_id, tournament_id, name, capacity)
  select club_id, id, '5.ª', 3 from public.tournaments where name = 'Copa parejas';
create temp table ids (k text primary key, id uuid);
insert into ids select 'cat', id from public.tournament_categories where name = '5.ª' and club_id = '00000000-0000-4000-a000-000000000001';
grant all on ids to authenticated, anon;

-- Otro club no toca la categoría.
select pg_temp.as_user('98888888-8888-4888-8888-888888888888');
select throws_ok(format($$select public.staff_add_pair(%L, 'Ana', 'Bea', '+529990000001')$$, (select id from ids where k = 'cat')),
  'P0002', 'category_not_found', 'otro club no inscribe');
reset role;

set local role anon;
select throws_ok(format($$select public.staff_add_pair(%L, 'Ana', 'Bea', '+529990000001')$$, (select id from ids where k = 'cat')),
  '42501', null, 'anon no puede');
reset role;

-- Recepción inscribe aunque las inscripciones estén cerradas.
select pg_temp.as_user('97777777-7777-4777-8777-777777777777');
select ok(public.staff_add_pair((select id from ids where k = 'cat'), 'Ana', 'Bea', '+529990000001') like 'T%', 'recepción inscribe con inscripciones cerradas');
select public.staff_add_pair((select id from ids where k = 'cat'), 'Caro', 'Dani', '+529990000002');
select public.staff_add_pair((select id from ids where k = 'cat'), 'Eva', 'Fer', '+529990000003');
select throws_ok(format($$select public.staff_add_pair(%L, 'Gil', 'Hugo', '+529990000004')$$, (select id from ids where k = 'cat')),
  'P0001', 'category_full', 'respeta el cupo');
select throws_ok(format($$select public.staff_add_pair(%L, 'G', 'Hugo', '+529990000004')$$, (select id from ids where k = 'cat')),
  '22023', 'names_required', 'pide los dos nombres');

-- Cuadro armado sin resultados: dar de baja lo borra para volver a armarlo.
select is(public.generate_bracket((select id from ids where k = 'cat')), 4, 'cuadro de 4');
insert into ids select 'eva', id from public.tournament_entries where player1 = 'Eva';
select lives_ok(format($$select public.staff_remove_pair(%L)$$, (select id from ids where k = 'eva')), 'da de baja');
select is((select count(*) from public.tournament_entries where category_id = (select id from ids where k = 'cat'))::int, 2, 'quedan 2 parejas');
select is((select count(*) from public.tournament_matches where category_id = (select id from ids where k = 'cat'))::int, 0, 'el cuadro sin resultados se borra');

-- Con resultados ya no se mueve.
select public.generate_bracket((select id from ids where k = 'cat'));
select public.record_match_result(m.id, m.entry1_id, '6-1 6-1')
  from public.tournament_matches m where m.category_id = (select id from ids where k = 'cat') and not m.is_bye and m.entry2_id is not null limit 1;
select throws_ok(format($$select public.staff_remove_pair(%L)$$, (select id from public.tournament_entries where player1 = 'Ana')),
  'P0001', 'bracket_started', 'no se da de baja con resultados');
select throws_ok(format($$select public.staff_add_pair(%L, 'Gil', 'Hugo', '+529990000004')$$, (select id from ids where k = 'cat')),
  'P0001', 'bracket_started', 'no se inscribe con resultados');
reset role;

-- Otro club no da de baja.
select pg_temp.as_user('98888888-8888-4888-8888-888888888888');
select throws_ok(format($$select public.staff_remove_pair(%L)$$, (select id from public.tournament_entries where player1 = 'Ana')),
  'P0002', 'entry_not_found', 'otro club no da de baja');
reset role;

select * from finish();
rollback;
