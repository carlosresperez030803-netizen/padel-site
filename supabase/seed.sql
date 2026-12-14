-- Datos ficticios de demostración (P08). Dos clubes en el mismo sistema (D-18).

insert into public.clubs (id, slug, name, plan, city, whatsapp_phone, primary_color) values
  ('00000000-0000-4000-a000-000000000001', 'ceiba-padel', 'Ceiba Pádel', 'directa', 'Mérida, Yuc.', '+529990000001', '#0D6B48'),
  ('00000000-0000-4000-a000-000000000002', 'club-demo-norte', 'Club Demo Norte', 'directa', 'Mérida, Yuc.', '+529990000002', '#1D4ED8');

insert into public.club_settings (club_id, deposit_mode, deposit_fixed_cents, deposit_percent, transfer_instructions) values
  ('00000000-0000-4000-a000-000000000001', 'fixed', 15000, null, 'Transfiere a la CLABE 0123 4567 8901 2345 67 (ficticia) o paga en mostrador.'),
  ('00000000-0000-4000-a000-000000000002', 'percent', null, 30, 'Transferencia ficticia. Usa tu folio como concepto.');

insert into public.venues (id, club_id, name) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'Ceiba Pádel · Mérida'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000002', 'Demo Norte');

update public.club_settings set slot_granularity_minutes = 60, allowed_durations_minutes = '{60,90}'
 where club_id = '00000000-0000-4000-a000-000000000001';

-- Ceiba: 4 canchas (01–04). Demo Norte: 2.
insert into public.courts (club_id, venue_id, label, is_covered, assign_order) values
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', '01', true, 1),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', '02', true, 2),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', '03', false, 3),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', '04', false, 4),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000002', 'A', true, 1),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000002', 'B', true, 2);

-- Todos los días de 07:00 a 23:00.
insert into public.opening_hours (club_id, venue_id, weekday, opens_at, closes_at)
select c.club_id, c.venue_id, d, '07:00', '23:00'
from (values
  ('00000000-0000-4000-a000-000000000001'::uuid, '00000000-0000-4000-b000-000000000001'::uuid),
  ('00000000-0000-4000-a000-000000000002'::uuid, '00000000-0000-4000-b000-000000000002'::uuid)
) as c(club_id, venue_id), generate_series(0, 6) as d;

-- Ceiba: $450 por 90 min nocturnos (P08).
insert into public.rates (club_id, venue_id, name, weekdays, starts_at, ends_at, duration_minutes, price_cents) values
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', 'Día 60', '{0,1,2,3,4,5,6}', '07:00', '17:00', 60, 25000),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', 'Día 90', '{0,1,2,3,4,5,6}', '07:00', '17:00', 90, 35000),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', 'Noche 60', '{0,1,2,3,4,5,6}', '17:00', '23:00', 60, 32000),
  ('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-b000-000000000001', 'Noche 90', '{0,1,2,3,4,5,6}', '17:00', '23:00', 90, 45000),
  ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-b000-000000000002', 'Tarifa única 90', '{0,1,2,3,4,5,6}', '07:00', '23:00', 90, 40000);

-- ─── Personal de prueba (solo local; contraseñas ficticias de desarrollo) ────
-- recepcion@ceiba.test / demo-ceiba-2026   (recepción de Ceiba Pádel)
-- dueno@ceiba.test     / demo-ceiba-2026   (propietario de Ceiba Pádel)
-- dueno@norte.test     / demo-norte-2026   (propietario de Club Demo Norte)
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt(u.pw, extensions.gen_salt('bf')), now(), now(), now(),
       '{"provider":"email","providers":["email"]}', '{}', '', '', '', ''
from (values
  ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'recepcion@ceiba.test', 'demo-ceiba-2026'),
  ('aaaaaaaa-0000-4000-8000-000000000002'::uuid, 'dueno@ceiba.test', 'demo-ceiba-2026'),
  ('aaaaaaaa-0000-4000-8000-000000000003'::uuid, 'dueno@norte.test', 'demo-norte-2026')
) as u(id, email, pw);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u where u.email like '%.test' and u.id::text like 'aaaaaaaa-%';

insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'reception'),
  ('00000000-0000-4000-a000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002', 'owner'),
  ('00000000-0000-4000-a000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000003', 'owner');
