-- Bloque 16 · Revisión de seguridad: permisos que sobraban y funciones del jugador.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email, aud, role) values
  ('99999999-9999-4999-8999-999999999999', 'recep-norte-seguridad@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000002', '99999999-9999-4999-8999-999999999999', 'reception');
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- Permisos de tabla
select ok(not has_table_privilege('anon', 'public.bookings', 'truncate'), 'anon no vacía tablas');
select ok(not has_table_privilege('authenticated', 'public.bookings', 'truncate'), 'el panel no vacía tablas');
select ok(not has_table_privilege('authenticated', 'public.promotions', 'insert'), 'promociones solo con funciones');
select ok(not has_table_privilege('anon', 'public.fixed_slots', 'insert'), 'anon no escribe turnos fijos');
select ok(has_table_privilege('authenticated', 'public.courts', 'update'), 'el dueño sigue editando canchas');

-- Funciones del jugador: solo el servidor
select ok(not has_function_privilege('authenticated', 'public.register_pair(uuid, text, text, text)', 'execute'), 'el panel no llama register_pair');
select ok(not has_function_privilege('authenticated', 'public.enroll_class(uuid, date, text, text)', 'execute'), 'el panel no llama enroll_class');
select ok(has_function_privilege('service_role', 'public.register_pair(uuid, text, text, text)', 'execute'), 'el servidor sí');

-- Recepción de otro club no aparta en este club, ni por el canal web.
select pg_temp.as_user('99999999-9999-4999-8999-999999999999');
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', now() + interval '3 days', 60, 'web')$$,
  '42501', 'not_club_staff', 'otro club no aparta por la web');
reset role;

-- El servidor de la app sí aparta por la web.
set local role service_role;
select lives_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', (current_date + 3 + time '12:00') at time zone 'America/Merida', 60, 'web')$$,
  'el servidor aparta por la web');
reset role;

select * from finish();
rollback;
