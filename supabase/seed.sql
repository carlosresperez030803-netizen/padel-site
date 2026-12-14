-- Datos ficticios de demostración (P08). Dos clubes en el mismo sistema (D-18).

insert into public.clubs (id, slug, name, plan, whatsapp_phone, primary_color) values
  ('00000000-0000-4000-a000-000000000001', 'ceiba-padel', 'Ceiba Pádel', 'directa', '+529990000001', '#0F5132'),
  ('00000000-0000-4000-a000-000000000002', 'club-demo-norte', 'Club Demo Norte', 'directa', '+529990000002', '#1D4ED8');

insert into public.club_settings (club_id, deposit_mode, deposit_fixed_cents, deposit_percent, transfer_instructions) values
  ('00000000-0000-4000-a000-000000000001', 'fixed', 15000, null, 'Transferencia ficticia. Usa tu folio como concepto.'),
  ('00000000-0000-4000-a000-000000000002', 'percent', null, 30, 'Transferencia ficticia. Usa tu folio como concepto.');

insert into public.venues (id, club_id, name) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'Ceiba Pádel · Mérida'),
  ('00000000-0000-4000-b000-000000000002', '00000000-0000-4000-a000-000000000002', 'Demo Norte');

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
