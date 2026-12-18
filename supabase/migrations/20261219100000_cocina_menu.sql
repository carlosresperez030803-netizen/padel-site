-- Bloque 17 · Cocina del club: menú solo para mostrar (sin pedidos ni reservas de mesa).
-- Es configuración por club (D-18): el club que tiene cocina carga su encabezado y sus platillos;
-- la pestaña «Cocina» aparece en su página solo si hay platillos activos.

create table public.club_kitchens (
  club_id uuid primary key references public.clubs (id) on delete cascade,
  name text not null check (length(name) between 2 and 60),
  tagline text check (length(tagline) <= 120),
  hours text check (length(hours) <= 120),
  note text check (length(note) <= 300),
  accent_color text check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club_kitchens (club_id) on delete cascade,
  section text not null check (length(section) between 2 and 40),
  name text not null check (length(name) between 2 and 80),
  description text check (length(description) <= 200),
  price_cents bigint check (price_cents is null or price_cents between 0 and 10000000),
  sort smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index menu_items_club_idx on public.menu_items (club_id, sort);

alter table public.club_kitchens enable row level security;
alter table public.menu_items enable row level security;

-- Lectura pública solo de clubes activos y de lo activo; el personal ve todo lo de su club.
create policy kitchens_public_read on public.club_kitchens for select to anon, authenticated
  using ((exists (select 1 from public.clubs c where c.id = club_id and c.is_active) and is_active)
         or (select private.is_club_member(club_id)));
create policy kitchens_owner_write on public.club_kitchens for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy menu_public_read on public.menu_items for select to anon, authenticated
  using ((exists (select 1 from public.club_kitchens k join public.clubs c on c.id = k.club_id
                  where k.club_id = menu_items.club_id and k.is_active and c.is_active) and is_active)
         or (select private.is_club_member(club_id)));
create policy menu_owner_write on public.menu_items for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));

revoke insert, update, delete, truncate, trigger, references on public.club_kitchens, public.menu_items from anon;
revoke truncate, trigger, references on public.club_kitchens, public.menu_items from authenticated;
