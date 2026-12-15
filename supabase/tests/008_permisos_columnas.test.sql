-- Auditoría · el propietario edita su marca, no su plan ni su dirección; anon no ejecuta funciones del personal.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email, aud, role) values
  ('44444444-4444-4444-8444-444444444444', 'owner-permisos@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '44444444-4444-4444-8444-444444444444', 'owner');

select set_config('request.jwt.claims', json_build_object('sub', '44444444-4444-4444-8444-444444444444', 'role', 'authenticated')::text, true);
set local role authenticated;

select lives_ok($$update public.clubs set name = 'Ceiba Renovado' where id = '00000000-0000-4000-a000-000000000001'$$,
  'el propietario cambia el nombre de su club');
select throws_ok($$update public.clubs set plan = 'arena' where id = '00000000-0000-4000-a000-000000000001'$$,
  '42501', null, 'el propietario no puede subirse de plan');
select throws_ok($$update public.clubs set slug = 'otro' where id = '00000000-0000-4000-a000-000000000001'$$,
  '42501', null, 'el propietario no cambia la dirección del club');
select throws_ok($$update public.club_settings set club_id = '00000000-0000-4000-a000-000000000002' where club_id = '00000000-0000-4000-a000-000000000001'$$,
  '42501', null, 'la configuración no cambia de club');
reset role;

set local role anon;
select throws_ok($$select public.cancel_enrollment('00000000-0000-4000-a000-000000000099')$$,
  '42501', null, 'anon no puede cancelar inscripciones');
select throws_ok($$select public.set_entry_paid('00000000-0000-4000-a000-000000000099', true)$$,
  '42501', null, 'anon no puede marcar pagos de torneo');
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', now() + interval '1 day', 60)$$,
  '42501', null, 'anon no aparta directo: pasa por el servidor con límite de peticiones');
select throws_ok($$select public.take_rate('x', 1, 60)$$, '42501', null, 'anon no toca el contador de peticiones');
reset role;

set local role service_role;
select ok((select public.take_rate('prueba', 2, 60)) and (select public.take_rate('prueba', 2, 60)), 'dentro del límite se permite');
select ok(not (select public.take_rate('prueba', 2, 60)), 'al pasar el límite se frena');
reset role;

select * from finish();
rollback;
