-- Bloque 17b · Cocina del club: foto y horario para destacarla y decir si está abierta ahora.
alter table public.club_kitchens
  add column photo_url text check (photo_url ~ '^https://'),
  add column opens_at time,
  add column closes_at time,
  add constraint club_kitchens_horario check ((opens_at is null) = (closes_at is null) and (opens_at is null or opens_at < closes_at));
