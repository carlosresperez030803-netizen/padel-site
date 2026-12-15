-- P45 · Retención con contador, reintento único (P74) y cero empalmes.
-- Lunes 21 dic 2026, 19:00 hora de Mérida. Ceiba tiene 4 canchas, Noche 90 = $450.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Estas pruebas usan inicios cada 30 minutos (P10), aunque la demo de Ceiba use 60.
update public.club_settings set slot_granularity_minutes = 30, allowed_durations_minutes = '{60,90,120}'
 where club_id = '00000000-0000-4000-a000-000000000001';

create temp table h (n int primary key, hold_id uuid, hold_token uuid, court_label text, expires_at timestamptz, price_cents bigint);
grant all on h to anon, service_role, authenticated;

insert into auth.users (id, email, aud, role) values
  ('22222222-2222-4222-8222-222222222222', 'recepcion-ceiba@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '22222222-2222-4222-8222-222222222222', 'reception');

-- Jugador web (anónimo) retiene: primera cancha por orden del club.
set local role service_role; -- el servidor de la app, en nombre del jugador
insert into h select 1, hold_id, hold_token, court_label, expires_at, price_cents
  from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
select is((select court_label from h where n = 1), '01', 'la web asigna la primera cancha (P47)');
select is((select price_cents from h where n = 1), 45000::bigint, 'precio nocturno de 90 min: $450');
select ok((select expires_at from h where n = 1) between now() + interval '6 minutes 59 seconds' and now() + interval '7 minutes 1 second',
  'contador web de 7 minutos');
set local role anon;
select is((select count(*) from public.bookings)::int, 0, 'anónimo no lee la agenda');
select is((select free_courts from public.available_slots('00000000-0000-4000-b000-000000000001', '2026-12-21', 90)
           where starts_at = '2026-12-21 19:00-06'), 3, 'la retención resta una cancha disponible');

-- El jugador (vía servidor) no puede capturar como recepción.
set local role service_role;
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90, 'reception')$$,
  '42501', 'not_club_staff', 'anónimo no captura como recepción');
reset role;

-- Recepción ve la retención con su tiempo restante (P66) y elige cancha (P80).
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.bookings where id = (select hold_id from h where n = 1) and status = 'hold' and hold_expires_at > now())::int, 1,
  'recepción ve la retención activa');
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:30-06', 90, 'reception',
    (select id from public.courts where label = '01' and venue_id = '00000000-0000-4000-b000-000000000001'))$$,
  'P0001', 'no_court_available', 'recepción no puede ocupar una cancha retenida por la web (P45)');
insert into h select 2, hold_id, hold_token, court_label, expires_at, price_cents
  from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90, 'reception',
    (select id from public.courts where label = '03' and venue_id = '00000000-0000-4000-b000-000000000001'));
select is((select court_label from h where n = 2), '03', 'recepción asigna la cancha 03 (P80)');
select ok((select expires_at from h where n = 2) > now() + interval '14 minutes', 'contador de recepción de 15 minutos (P75)');
reset role;

-- Se llenan las 4 canchas; la quinta persona recibe alternativas.
set local role service_role; -- el servidor de la app, en nombre del jugador
insert into h select 3, hold_id, hold_token, court_label, expires_at, price_cents
  from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
insert into h select 4, hold_id, hold_token, court_label, expires_at, price_cents
  from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
select is((select string_agg(court_label, ',' order by n) from h), '01,03,02,04', 'cada persona recibe una cancha distinta');
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:30-06', 60)$$,
  'P0001', 'no_court_available', 'sin canchas libres: nadie obtiene un empalme');

-- Intervalo que empieza justo al terminar otro no se empalma (P10).
insert into h select 5, hold_id, hold_token, court_label, expires_at, price_cents
  from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 20:30-06', 90);
select is((select court_label from h where n = 5), '01', '20:30 cabe después de 19:00–20:30');

-- Validaciones de horario.
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 06:00-06', 60)$$,
  '22023', 'outside_opening_hours', 'fuera de horario');
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 45)$$,
  '22023', 'duration_not_allowed', 'duración no permitida');
select throws_ok($$select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-01 19:00-06', 90)$$,
  '22023', 'start_in_past', 'no se retiene en el pasado');
reset role;

-- Vence la retención 1 (cancha 01). El reintento antes de vencer no aplica.
set local role service_role; -- el servidor de la app, en nombre del jugador
select throws_ok(format('select public.retry_hold(%L, %L)', (select hold_id from h where n = 1), (select hold_token from h where n = 1)),
  'P0001', 'hold_still_active', 'no se reintenta antes de vencer');
reset role;
update public.bookings set hold_expires_at = now() - interval '1 second' where id = (select hold_id from h where n = 1);

-- Cancha sigue libre: reintento único por la mitad (3.5 min). Un segundo reintento falla (V24).
set local role service_role; -- el servidor de la app, en nombre del jugador
create temp table r as select public.retry_hold((select hold_id from h where n = 1), (select hold_token from h where n = 1)) as new_expires;
select ok((select new_expires from r) between now() + interval '209 seconds' and now() + interval '211 seconds', 'reintento por la mitad del plazo (P74)');
reset role;
update public.bookings set hold_expires_at = now() - interval '1 second' where id = (select hold_id from h where n = 1);
set local role service_role; -- el servidor de la app, en nombre del jugador
select throws_ok(format('select public.retry_hold(%L, %L)', (select hold_id from h where n = 1), (select hold_token from h where n = 1)),
  'P0001', 'hold_retry_used', 'solo un reintento (V24)');

-- Vencida, otra persona la toma; el reintento de la primera ya no desplaza a nadie.
insert into h select 6, hold_id, hold_token, court_label, expires_at, price_cents
  from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
select is((select court_label from h where n = 6), '01', 'la cancha vencida queda libre para otra persona');
reset role;

select * from finish();
rollback;
