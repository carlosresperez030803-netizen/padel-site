-- Bloque 18 · Identidad del club: lectura pública, escritura solo del dueño de ese club.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email, aud, role) values
  ('66666666-6666-4666-8666-666666666661', 'dueno-identidad@example.test', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666662', 'dueno-otro-identidad@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '66666666-6666-4666-8666-666666666661', 'owner'),
  ('00000000-0000-4000-a000-000000000002', '66666666-6666-4666-8666-666666666662', 'owner');
insert into public.club_identity (club_id, style, hero_title) values ('00000000-0000-4000-a000-000000000001', 'comunidad', 'Es hora');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

set local role anon;
select is((select style from public.club_identity where club_id = '00000000-0000-4000-a000-000000000001'), 'comunidad', 'el público ve el estilo');
select throws_ok($$update public.club_identity set hero_title = 'Hackeado'$$, '42501', null, 'anon no edita la identidad');
reset role;

select pg_temp.as_user('66666666-6666-4666-8666-666666666662');
update public.club_identity set hero_title = 'Ajeno' where club_id = '00000000-0000-4000-a000-000000000001';
select is((select hero_title from public.club_identity where club_id = '00000000-0000-4000-a000-000000000001'), 'Es hora', 'otro dueño no la cambia');
reset role;

select pg_temp.as_user('66666666-6666-4666-8666-666666666661');
select lives_ok($$update public.club_identity set hero_title = 'Es hora de jugar' where club_id = '00000000-0000-4000-a000-000000000001'$$, 'el dueño la edita');
select throws_ok($$update public.club_identity set hero_image_url = 'javascript:alert(1)' where club_id = '00000000-0000-4000-a000-000000000001'$$, '23514', null, 'solo fotos https');
select throws_ok($$update public.club_identity set style = 'otro' where club_id = '00000000-0000-4000-a000-000000000001'$$, '23514', null, 'solo estilos del producto');
reset role;

select * from finish();
rollback;
