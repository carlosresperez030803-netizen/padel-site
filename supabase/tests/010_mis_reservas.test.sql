-- Bloque 10 · «Mis reservas» y cambio de horario por el jugador (P52, P28).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create temp table nx as select ((now() at time zone 'America/Merida')::date + 10) as d;
create temp table h as select * from public.create_hold('00000000-0000-4000-b000-000000000001',
  ((select d from nx) + time '19:00') at time zone 'America/Merida', 90, 'web', null);
create temp table f as select * from public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana Cambio', '+529995550000');
grant all on nx, h, f to anon, service_role, authenticated;

-- Directa no tiene «Mis reservas».
set local role service_role;
select ok(not public.verify_player('00000000-0000-4000-a000-000000000001', (select folio from f), '+529995550000'), 'Directa no tiene Mis reservas');
reset role;

update public.clubs set plan = 'club' where id = '00000000-0000-4000-a000-000000000001';
set local role service_role;
select ok(public.verify_player('00000000-0000-4000-a000-000000000001', (select folio from f), '+529995550000'), 'folio y celular correctos');
select ok(not public.verify_player('00000000-0000-4000-a000-000000000001', (select folio from f), '+529995559999'), 'otro celular no entra');
select ok(not public.verify_player('00000000-0000-4000-a000-000000000002', (select folio from f), '+529995550000'), 'el folio no sirve en otro club');
select is((select player_phone from public.player_from_token((select public_token from f))), '+529995550000', 'el enlace del folio identifica al jugador');
select is((select count(*) from public.player_bookings('00000000-0000-4000-a000-000000000001', '+529995550000'))::int, 1, 've su reserva');
select ok((select can_change from public.player_bookings('00000000-0000-4000-a000-000000000001', '+529995550000')), 'puede cambiar horario');
reset role;

set local role anon;
select throws_ok($$select * from public.player_bookings('00000000-0000-4000-a000-000000000001', '+529995550000')$$, '42501', null, 'anon no lista reservas por celular');
reset role;

-- Cambiar a una hora ocupada en todas las canchas falla; a una libre funciona y conserva folio.
set local role service_role;
select throws_ok(format($$select * from public.player_reschedule('00000000-0000-4000-a000-000000000001', '+529995550000', %L, %L)$$,
  (select hold_id from h), ((select d from nx) + time '19:00') at time zone 'America/Merida'), '22023', 'same_time', 'no se cambia a la misma hora');
select is((select folio from public.player_reschedule('00000000-0000-4000-a000-000000000001', '+529995550000', (select hold_id from h),
  ((select d from nx) + time '21:00') at time zone 'America/Merida')), (select folio from f), 'cambia de hora y conserva el folio');
select is((select starts_at from public.bookings where id = (select hold_id from h)), ((select d from nx) + time '21:00') at time zone 'America/Merida', 'la reserva quedó en la nueva hora');
select is((select count(*) from public.booking_events where booking_id = (select hold_id from h) and kind = 'rescheduled')::int, 1, 'queda en el historial');
select throws_ok(format($$select * from public.player_reschedule('00000000-0000-4000-a000-000000000001', '+529995550000', %L, %L)$$,
  (select hold_id from h), ((select d from nx) + time '17:00') at time zone 'America/Merida'), 'P0001', 'change_limit_reached', 'solo un cambio por reserva');
select throws_ok(format($$select * from public.player_reschedule('00000000-0000-4000-a000-000000000001', '+529995559999', %L, %L)$$,
  (select hold_id from h), ((select d from nx) + time '17:00') at time zone 'America/Merida'), 'P0002', 'booking_not_found', 'otro celular no cambia la reserva');
reset role;

select * from finish();
rollback;
