-- D-18 · Ningún club ve ni cambia los datos internos de otro.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Personal ficticio: propietaria de Ceiba, recepción de Ceiba, propietario de Demo Norte.
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'owner-ceiba@example.test', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'recepcion-ceiba@example.test', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'owner-norte@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('00000000-0000-4000-a000-000000000001', '22222222-2222-4222-8222-222222222222', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '33333333-3333-4333-8333-333333333333', 'owner');

create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- Anónimo: ve el catálogo público, no las reglas internas.
set local role anon;
select is((select count(*) from public.courts where club_id in ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002'))::int, 6, 'anónimo ve las canchas de los clubes activos');
select is((select count(*) from public.club_settings)::int, 0, 'anónimo no ve reglas internas');
select is((select count(*) from public.club_members)::int, 0, 'anónimo no ve al personal');
reset role;

-- Propietaria de Ceiba.
select pg_temp.login('11111111-1111-4111-8111-111111111111');
select results_eq('select club_id from public.club_settings',
  $$values ('00000000-0000-4000-a000-000000000001'::uuid)$$, 'propietaria ve solo las reglas de su club');
select is((select count(*) from public.club_members where club_id <> '00000000-0000-4000-a000-000000000001')::int, 0, 'propietaria no ve personal de otro club');
update public.club_settings set hold_minutes_web = 8 where club_id = '00000000-0000-4000-a000-000000000002';
update public.club_settings set buffer_minutes = 10 where club_id = '00000000-0000-4000-a000-000000000001';
update public.courts set label = 'X' where club_id = '00000000-0000-4000-a000-000000000002';
reset role;
select is((select hold_minutes_web from public.club_settings where club_id = '00000000-0000-4000-a000-000000000002')::int, 7,
  'no puede cambiar las reglas de otro club');
select is((select count(*) from public.courts where label = 'X')::int, 0, 'no puede cambiar canchas de otro club');
select is((select buffer_minutes from public.club_settings where club_id = '00000000-0000-4000-a000-000000000001')::int, 10, 'propietaria sí cambia las reglas de su club');

-- Recepción de Ceiba: lee, pero no cambia la configuración.
select pg_temp.login('22222222-2222-4222-8222-222222222222');
select is((select count(*) from public.club_settings)::int, 1, 'recepción ve las reglas de su club');
update public.club_settings set hold_minutes_web = 9;
reset role;
select is((select hold_minutes_web from public.club_settings where club_id = '00000000-0000-4000-a000-000000000001')::int, 7,
  'recepción no cambia la configuración');

-- Nadie se da de alta como personal desde la app.
select pg_temp.login('33333333-3333-4333-8333-333333333333');
select throws_ok(
  $$insert into public.club_members (club_id, user_id, role) values ('00000000-0000-4000-a000-000000000001', '33333333-3333-4333-8333-333333333333', 'owner')$$,
  '42501', null, 'no puede unirse a otro club');
reset role;

select * from finish();
rollback;
