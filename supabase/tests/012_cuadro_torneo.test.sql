-- Bloque 12 · Cuadro del torneo con resultados (P55).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email, aud, role) values
  ('95555555-5555-4555-8555-555555555555', 'owner-ceiba-cuadro@example.test', 'authenticated', 'authenticated'),
  ('96666666-6666-4666-8666-666666666666', 'owner-norte-cuadro@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '95555555-5555-4555-8555-555555555555', 'owner'),
  ('00000000-0000-4000-a000-000000000002', '96666666-6666-4666-8666-666666666666', 'owner');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

update public.clubs set plan = 'arena' where id = '00000000-0000-4000-a000-000000000001';
insert into public.tournaments (club_id, name, starts_on, entry_cents) values ('00000000-0000-4000-a000-000000000001', 'Copa cuadro', current_date + 3, 0);
insert into public.tournament_categories (club_id, tournament_id, name, capacity)
  select club_id, id, '4.ª', 8 from public.tournaments where name = 'Copa cuadro';
create temp table ids (k text primary key, id uuid);
insert into ids select 'cat', id from public.tournament_categories where name = '4.ª' and club_id = '00000000-0000-4000-a000-000000000001';
-- Cinco parejas: cuadro de 8 con tres descansos.
insert into public.tournament_entries (club_id, category_id, player1, player2, contact_phone, code)
  select '00000000-0000-4000-a000-000000000001', (select id from ids where k = 'cat'), 'A' || i, 'B' || i, '+52999000000' || i, 'T' || i
    from generate_series(1, 5) i;
create temp table seeds as select array_agg(id order by player1) as a from public.tournament_entries where category_id = (select id from ids where k = 'cat');
grant all on ids, seeds to authenticated, anon;

select pg_temp.as_user('96666666-6666-4666-8666-666666666666');
select throws_ok(format($$select public.generate_bracket(%L)$$, (select id from ids where k = 'cat')), 'P0002', 'category_not_found', 'otro club no arma el cuadro');
reset role;

select pg_temp.as_user('95555555-5555-4555-8555-555555555555');
select is(public.generate_bracket((select id from ids where k = 'cat'), (select a from seeds)), 8, 'cuadro de 8 para 5 parejas');
select is((select count(*) from public.tournament_matches where category_id = (select id from ids where k = 'cat'))::int, 7, '7 partidos');
select is((select count(*) from public.tournament_matches where category_id = (select id from ids where k = 'cat') and is_bye)::int, 3, '3 descansos');
select is((select count(*) from public.tournament_matches where category_id = (select id from ids where k = 'cat') and round = 1 and is_bye and winner_id is null)::int, 0,
  'cada descanso pasa a su pareja');
-- Siembra 1 (A1) descansa y ya espera en semifinal.
select is((select entry1_id from public.tournament_matches where category_id = (select id from ids where k = 'cat') and round = 2 and slot = 0),
  (select a[1] from seeds), 'la siembra 1 pasa directo a semifinal');
select ok(not (select registration_open from public.tournaments where name = 'Copa cuadro'), 'armar el cuadro cierra inscripciones');

-- Único partido real de primera ronda: siembra 4 vs 5 (posición 1).
insert into ids select 'm45', id from public.tournament_matches where category_id = (select id from ids where k = 'cat') and round = 1 and slot = 1;
select throws_ok(format($$select public.record_match_result(%L, %L, '6-4 6-4')$$, (select id from ids where k = 'm45'), (select a[1] from seeds)),
  '22023', 'invalid_winner', 'el ganador debe jugar ese partido');
select lives_ok(format($$select public.record_match_result(%L, %L, '6-4 3-6 10-7')$$, (select id from ids where k = 'm45'), (select a[5] from seeds)),
  'se captura el resultado');
select is((select entry2_id from public.tournament_matches where category_id = (select id from ids where k = 'cat') and round = 2 and slot = 0),
  (select a[5] from seeds), 'el ganador avanza a semifinal');

-- Semifinal con resultado: ya no se corrige el partido anterior sin borrar este.
insert into ids select 'sf', id from public.tournament_matches where category_id = (select id from ids where k = 'cat') and round = 2 and slot = 0;
select public.record_match_result((select id from ids where k = 'sf'), (select a[1] from seeds), '6-2 6-2');
select throws_ok(format($$select public.record_match_result(%L, %L, '6-4 6-4')$$, (select id from ids where k = 'm45'), (select a[4] from seeds)),
  'P0001', 'next_match_played', 'no se corrige si el siguiente ya se jugó');
select throws_ok(format($$select public.generate_bracket(%L)$$, (select id from ids where k = 'cat')), 'P0001', 'bracket_started', 'no se rehace con resultados');
reset role;

set local role anon;
select is((select count(*) from public.tournament_matches)::int, 0, 'anon no lee la tabla');
select is((select count(*) from public.club_brackets('00000000-0000-4000-a000-000000000001') where winner is not null and not is_bye)::int, 2,
  'el cuadro público muestra los resultados');
reset role;

select * from finish();
rollback;
