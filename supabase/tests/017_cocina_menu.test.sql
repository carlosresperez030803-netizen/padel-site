-- Bloque 17 · Cocina del club: lectura pública, escritura solo del dueño de ese club.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email, aud, role) values
  ('77777777-7777-4777-8777-777777777771', 'dueno-cocina@example.test', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777772', 'recep-cocina@example.test', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777773', 'dueno-otro@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '77777777-7777-4777-8777-777777777771', 'owner'),
  ('00000000-0000-4000-a000-000000000001', '77777777-7777-4777-8777-777777777772', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '77777777-7777-4777-8777-777777777773', 'owner');
insert into public.club_kitchens (club_id, name) values ('00000000-0000-4000-a000-000000000001', 'Cocina Ceiba');
insert into public.menu_items (club_id, section, name, price_cents, is_active) values
  ('00000000-0000-4000-a000-000000000001', 'Desayunos', 'Chilaquiles', 12000, true),
  ('00000000-0000-4000-a000-000000000001', 'Desayunos', 'Oculto', 10000, false);
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

set local role anon;
select is((select count(*)::int from public.menu_items where club_id = '00000000-0000-4000-a000-000000000001'), 1, 'el público ve solo lo activo');
select is((select count(*)::int from public.club_kitchens), 1, 'el público ve la cocina activa');
select throws_ok($$insert into public.menu_items (club_id, section, name) values ('00000000-0000-4000-a000-000000000001', 'Bebidas', 'Agua')$$,
  '42501', null, 'anon no escribe en el menú');
reset role;

select pg_temp.as_user('77777777-7777-4777-8777-777777777772');
select is((select count(*)::int from public.menu_items), 2, 'recepción ve también lo inactivo');
select throws_ok($$insert into public.menu_items (club_id, section, name) values ('00000000-0000-4000-a000-000000000001', 'Bebidas', 'Agua')$$,
  '42501', null, 'recepción no edita el menú');
reset role;

select pg_temp.as_user('77777777-7777-4777-8777-777777777771');
select lives_ok($$insert into public.menu_items (club_id, section, name) values ('00000000-0000-4000-a000-000000000001', 'Bebidas', 'Agua')$$,
  'el dueño edita su menú');
reset role;

select pg_temp.as_user('77777777-7777-4777-8777-777777777773');
select throws_ok($$insert into public.menu_items (club_id, section, name) values ('00000000-0000-4000-a000-000000000001', 'Bebidas', 'Refresco')$$,
  '42501', null, 'el dueño de otro club no edita este menú');
select is((select count(*)::int from public.menu_items where name = 'Oculto'), 0, 'otro club no ve lo inactivo');
reset role;

select * from finish();
rollback;
