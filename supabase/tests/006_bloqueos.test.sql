-- Bloque 6 · Bloqueos (P14), cierre por lluvia (P60), reapertura manual (P78), cancelación (P77),
-- vencimiento del apartado sin anticipo y «Contacto realizado» (P81).
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users (id, email, aud, role) values
  ('62222222-2222-4222-8222-222222222222', 'recepcion-bloqueos@example.test', 'authenticated', 'authenticated'),
  ('63333333-3333-4333-8333-333333333333', 'owner-norte-bloqueos@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '62222222-2222-4222-8222-222222222222', 'reception'),
  ('00000000-0000-4000-a000-000000000002', '63333333-3333-4333-8333-333333333333', 'owner');

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create temp table ids (k text primary key, id uuid);
create temp table v (k text primary key, t text);
grant all on ids, v to anon, service_role, authenticated;

-- Cancha 01 de Ceiba y una reserva confirmada el martes 29 de 19:00 a 20:30.
insert into ids select 'c01', id from public.courts where club_id = '00000000-0000-4000-a000-000000000001' and label = '01';
insert into ids select 'c02', id from public.courts where club_id = '00000000-0000-4000-a000-000000000001' and label = '02';
create temp table h as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-29 19:00-06', 90, 'web');
create temp table f as select * from public.submit_hold((select hold_id from h), (select hold_token from h), 'Ana López', '+529991234567');
grant all on h, f to anon, service_role, authenticated;
insert into ids select 'booking', id from public.bookings where folio = (select folio from f);
select is((select court_id from public.bookings where id = (select id from ids where k = 'booking')), (select id from ids where k = 'c01'),
  'la reserva quedó en la cancha 01');

-- Otro club no bloquea canchas de Ceiba; anónimo tampoco.
select pg_temp.as_user('63333333-3333-4333-8333-333333333333');
select throws_ok(format($$select public.block_court(%L, '2026-12-29 07:00-06', '2026-12-29 09:00-06', 'Mantenimiento')$$, (select id from ids where k = 'c01')),
  'P0002', 'court_not_found', 'otro club no bloquea canchas ajenas');
reset role;
set local role anon;
select throws_ok(format($$select public.block_court(%L, '2026-12-29 07:00-06', '2026-12-29 09:00-06', 'Mantenimiento')$$, (select id from ids where k = 'c01')),
  '42501', null, 'anónimo no bloquea');
reset role;

-- Mantenimiento sobre una reserva: no bloquea sin desplazar.
select pg_temp.as_user('62222222-2222-4222-8222-222222222222');
select throws_ok(format($$select public.block_court(%L, '2026-12-29 18:00-06', '2026-12-29 21:00-06', 'Cambio de red')$$, (select id from ids where k = 'c01')),
  'P0001', 'court_has_bookings', 'un bloqueo no pisa reservas sin desplazarlas');
select throws_ok(format($$select public.block_court(%L, '2026-12-29 08:00-06', '2026-12-29 09:00-06', 'x')$$, (select id from ids where k = 'c01')),
  '22023', 'reason_required', 'el bloqueo pide motivo');

-- Bloqueo de mañana en la cancha 02: la web deja de ofrecerla.
insert into ids select 'block2', public.block_court((select id from ids where k = 'c02'), '2026-12-29 07:00-06', '2026-12-29 12:00-06', 'Mantenimiento de piso');
reset role;
select is((select free_courts from public.available_slots('00000000-0000-4000-b000-000000000001', '2026-12-29', 60)
           where starts_at = '2026-12-29 08:00-06'), 3, 'la cancha bloqueada no se ofrece');
select pg_temp.as_user('62222222-2222-4222-8222-222222222222');
select throws_ok(format($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-29 08:00-06', 60, 'reception', %L)$$, (select id from ids where k = 'c02')),
  'P0001', 'no_court_available', 'recepción no puede retener sobre un bloqueo');

-- Lluvia: cierra la cancha 01 de 18:00 a 22:00 y desplaza la reserva (P60).
insert into ids select 'rain', public.block_court((select id from ids where k = 'c01'), '2026-12-29 18:00-06', '2026-12-29 22:00-06', 'Lluvia', true);
select results_eq(format($$select status::text, status_reason from public.bookings where id = %L$$, (select id from ids where k = 'booking')),
  $$values ('displaced', 'Lluvia')$$, 'la reserva pasa a Desplazada con el motivo');
reset role;
select is((select free_courts from public.available_slots('00000000-0000-4000-b000-000000000001', '2026-12-29', 90)
           where starts_at = '2026-12-29 19:00-06'), 3, 'la cancha cerrada por lluvia no se ofrece');
select results_eq(format($$select status::text from public.get_folio((select public_token from f))$$),
  $$values ('displaced')$$, 'el folio muestra Desplazada');

-- No se restaura mientras siga el bloqueo; tras reabrir sí (P78), y solo cuando recepción lo confirma.
select pg_temp.as_user('62222222-2222-4222-8222-222222222222');
select throws_ok(format('select public.restore_booking(%L)', (select id from ids where k = 'booking')),
  'P0001', 'court_still_blocked', 'no regresa a Confirmada con la cancha cerrada');
select lives_ok(format('select public.unblock_court(%L)', (select id from ids where k = 'rain')), 'recepción reabre la cancha');
select is((select status::text from public.bookings where id = (select id from ids where k = 'booking')), 'displaced',
  'al reabrir, la desplazada no vuelve sola');
select is(public.restore_booking((select id from ids where k = 'booking'))::text, 'reserved',
  'recepción la confirma y vuelve a su estado anterior (Apartada)');

-- Historial con quién y por qué.
select results_eq(format($$select kind from public.booking_events where booking_id = %L order by created_at, kind$$, (select id from ids where k = 'booking')),
  $$values ('displaced'), ('restored')$$, 'el historial guarda desplazamiento y restauración');
select throws_ok('delete from public.booking_events', '42501', null, 'el historial no se borra');

-- «Contacto realizado» (P81).
select lives_ok(format('select public.mark_contacted(%L)', (select id from ids where k = 'booking')), 'se marca contacto realizado');

-- Cancelación con motivo: libera la cancha.
select throws_ok(format($$select public.cancel_booking(%L, '')$$, (select id from ids where k = 'booking')),
  '22023', 'reason_required', 'cancelar pide motivo');
select lives_ok(format($$select public.cancel_booking(%L, 'El jugador llamó para cancelar')$$, (select id from ids where k = 'booking')),
  'recepción cancela');
reset role;
select is((select free_courts from public.available_slots('00000000-0000-4000-b000-000000000001', '2026-12-29', 90)
           where starts_at = '2026-12-29 19:00-06'), 4, 'la cancha cancelada vuelve a ofrecerse');

-- Vencimiento: un apartado cuyo plazo pasó queda «Vencida» al consultar disponibilidad.
create temp table h2 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-30 19:00-06', 90, 'web');
create temp table f2 as select * from public.submit_hold((select hold_id from h2), (select hold_token from h2), 'Luis Canché', '+529991112233');
grant all on h2, f2 to anon, service_role, authenticated;
update public.bookings set deposit_due_at = now() - interval '1 minute' where folio = (select folio from f2);
select is((select free_courts from public.available_slots('00000000-0000-4000-b000-000000000001', '2026-12-30', 90)
           where starts_at = '2026-12-30 19:00-06'), 4, 'el apartado vencido libera la cancha');
select results_eq($$select status::text, payment_status::text from public.bookings where folio = (select folio from f2)$$,
  $$values ('expired', 'pending')$$, 'queda Vencida sin dinero de por medio');
select is((select count(*)::int from public.booking_events e join public.bookings b on b.id = e.booking_id
           where b.folio = (select folio from f2) and e.kind = 'expired' and e.created_by is null), 1,
  'el vencimiento queda en el historial como acción del sistema');

select * from finish();
rollback;
