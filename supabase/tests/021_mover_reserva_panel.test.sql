-- Bloque 22 · El personal del club mueve una reserva de hora o cancha; nadie más puede y no hay empalmes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

create temp table h as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2027-01-12 08:00-06', 60);
create temp table f as select * from public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana López', '+529991234567');
create temp table h2 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2027-01-12 10:00-06', 60);
create temp table f2 as select * from public.submit_hold((select hold_id from h2), (select hold_token from h2), 'Luis Pérez', '+529991234568');
create temp table k as select (select court_id from public.bookings where id = (select hold_id from h2)) as busy,
  (select id from public.courts where venue_id = '00000000-0000-4000-b000-000000000001' and is_active
     and id <> (select court_id from public.bookings where id = (select hold_id from h)) order by assign_order limit 1) as other;
insert into auth.users (id, email, aud, role) values
  ('99999999-9999-4999-8999-999999999991', 'recepcion-mover@example.test', 'authenticated', 'authenticated'),
  ('99999999-9999-4999-8999-999999999992', 'otro-club-mover@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '99999999-9999-4999-8999-999999999991', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '99999999-9999-4999-8999-999999999992', 'owner');
grant all on h, f, h2, f2, k to authenticated;
create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select pg_temp.as_user('99999999-9999-4999-8999-999999999992');
select throws_ok(format('select public.staff_move_booking(%L, %L, %L)', (select hold_id from h), (select other from k), '2027-01-12 12:00-06'),
  'P0002', 'booking_not_found', 'otro club no puede moverla');
reset role;
select pg_temp.as_user('99999999-9999-4999-8999-999999999991');
select throws_ok(format('select public.staff_move_booking(%L, %L, %L)', (select hold_id from h), (select busy from k), '2027-01-12 10:00-06'),
  'P0001', 'no_court_available', 'no se encima con otra reserva');
select lives_ok(format('select public.staff_move_booking(%L, %L, %L)', (select hold_id from h), (select other from k), '2027-01-12 12:00-06'),
  'recepción la mueve a otra hora y cancha');
select throws_ok(format('select public.staff_move_booking(%L, %L, %L)', (select hold_id from h), (select other from k), '2020-01-01 12:00-06'),
  '22023', 'start_in_past', 'no se mueve al pasado');
reset role;
select is((select starts_at from public.bookings where id = (select hold_id from h)), '2027-01-12 12:00-06'::timestamptz, 'quedó en la nueva hora');
select is((select court_id from public.bookings where id = (select hold_id from h)), (select other from k), 'y en la nueva cancha');
select is((select count(*) from public.booking_events where booking_id = (select hold_id from h) and kind = 'rescheduled')::int, 1, 'queda en el historial');

select * from finish();
rollback;
