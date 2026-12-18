-- Bloque 18 · Identidad del club: cada club se ve como su marca, con el mismo funcionamiento.
-- Es configuración (D-18): el estilo es un diseño del producto que cualquier club puede elegir,
-- y las fotos, frases y galería son del club.

create table public.club_identity (
  club_id uuid primary key references public.clubs (id) on delete cascade,
  style text not null default 'comunidad' check (style in ('comunidad', 'deportivo')),
  hero_image_url text check (hero_image_url ~ '^https://'),
  hero_title text check (length(hero_title) between 2 and 80),
  hero_lead text check (length(hero_lead) <= 200),
  hero_note text check (length(hero_note) <= 40),
  instagram text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  gallery jsonb not null default '[]' check (jsonb_typeof(gallery) = 'array' and jsonb_array_length(gallery) <= 8),
  updated_at timestamptz not null default now()
);

alter table public.club_identity enable row level security;
create policy identity_public_read on public.club_identity for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active)
         or (select private.is_club_member(club_id)));
create policy identity_owner_write on public.club_identity for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));

revoke insert, update, delete, truncate, trigger, references on public.club_identity from anon;
revoke truncate, trigger, references on public.club_identity from authenticated;
