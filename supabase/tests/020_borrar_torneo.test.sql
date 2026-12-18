-- Bloque 20 · Solo el propietario de ese club elimina un torneo, con todo lo que cuelga de él.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, email, aud, role) values
  ('88888888-8888-4888-8888-888888888881', 'dueno-torneo@example.test', 'authenticated', 'authenticated'),
  ('88888888-8888-4888-8888-888888888882', 'recepcion-torneo@example.test', 'authenticated', 'authenticated'),
  ('88888888-8888-4888-8888-888888888883', 'dueno-otro-torneo@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '88888888-8888-4888-8888-888888888881', 'owner'),
  ('00000000-0000-4000-a000-000000000001', '88888888-8888-4888-8888-888888888882', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '88888888-8888-4888-8888-888888888883', 'owner');
insert into public.tournaments (id, club_id, name, starts_on, entry_cents)
  values ('88888888-0000-4000-8000-000000000001', '00000000-0000-4000-a000-000000000001', 'Torneo de prueba', '2027-01-10', 50000);
insert into public.tournament_categories (id, club_id, tournament_id, name, capacity)
  values ('88888888-0000-4000-8000-000000000002', '00000000-0000-4000-a000-000000000001', '88888888-0000-4000-8000-000000000001', '4.ª', 8);
insert into public.tournament_entries (club_id, category_id, player1, player2, contact_phone, code)
  values ('00000000-0000-4000-a000-000000000001', '88888888-0000-4000-8000-000000000002', 'Ana', 'Eva', '+529991234567', 'T1'),
         ('00000000-0000-4000-a000-000000000001', '88888888-0000-4000-8000-000000000002', 'Luis', 'Juan', '+529991234568', 'T2');
insert into public.tournament_matches (club_id, category_id, round, slot, entry1_id, entry2_id)
  select '00000000-0000-4000-a000-000000000001', '88888888-0000-4000-8000-000000000002', 1, 1,
         (select id from public.tournament_entries where code = 'T1'), (select id from public.tournament_entries where code = 'T2');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select pg_temp.as_user('88888888-8888-4888-8888-888888888882');
select throws_ok($$select public.delete_tournament('88888888-0000-4000-8000-000000000001')$$, 'P0002', 'tournament_not_found', 'recepción no elimina torneos');
reset role;
select pg_temp.as_user('88888888-8888-4888-8888-888888888883');
select throws_ok($$select public.delete_tournament('88888888-0000-4000-8000-000000000001')$$, 'P0002', 'tournament_not_found', 'el dueño de otro club tampoco');
reset role;
select pg_temp.as_user('88888888-8888-4888-8888-888888888881');
select lives_ok($$select public.delete_tournament('88888888-0000-4000-8000-000000000001')$$, 'el propietario lo elimina aunque tenga cuadro');
reset role;
select is((select count(*) from public.tournaments where id = '88888888-0000-4000-8000-000000000001')::int, 0, 'el torneo ya no existe');
select is((select count(*) from public.tournament_entries where category_id = '88888888-0000-4000-8000-000000000002')::int, 0, 'sus parejas tampoco');

select * from finish();
rollback;
