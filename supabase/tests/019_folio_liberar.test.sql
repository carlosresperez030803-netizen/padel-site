-- Bloque 19 · El jugador libera su apartado desde el folio; con pago, no puede.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

create temp table h as
  select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-22 08:00-06', 60);
create temp table f as select * from public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana López', '+529991234567');
create temp table h2 as
  select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-22 10:00-06', 60);
create temp table f2 as select * from public.submit_hold((select hold_id from h2), (select hold_token from h2), 'Luis Pérez', '+529991234568');
insert into auth.users (id, email, aud, role) values ('77777777-7777-4777-8777-777777777771', 'recepcion-liberar@example.test', 'authenticated', 'authenticated');
insert into public.payments (club_id, booking_id, amount_cents, method, idempotency_key, created_by)
  select b.club_id, b.id, 15000, 'transfer', gen_random_uuid(), '77777777-7777-4777-8777-777777777771' from public.bookings b where b.id = (select hold_id from h2);
grant all on h, f, h2, f2 to anon;

set local role anon;
select throws_ok(format('select public.player_release_hold(%L)', gen_random_uuid()), 'P0002', 'booking_not_found', 'un enlace inventado no libera nada');
select lives_ok(format('select public.player_release_hold(%L)', (select public_token from f)), 'el jugador libera su apartado');
select is((select status::text from public.get_folio((select public_token from f))), 'cancelled', 'la reserva queda cancelada');
select throws_ok(format('select public.player_release_hold(%L)', (select public_token from f)), 'P0001', 'not_releasable', 'no se libera dos veces');
select throws_ok(format('select public.player_release_hold(%L)', (select public_token from f2)), 'P0001', 'not_releasable', 'con un pago registrado, solo el club cancela');
reset role;

select is((select count(*) from public.booking_events where booking_id = (select hold_id from h) and to_status = 'cancelled')::int, 1, 'queda en el historial');
select throws_ok($$update public.club_settings set bank_clabe = '12345' where club_id = '00000000-0000-4000-a000-000000000001'$$, '23514', null, 'la CLABE lleva 18 dígitos');

select * from finish();
rollback;
