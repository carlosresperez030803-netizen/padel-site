-- Bloque 1 · Base multicliente (D-18)
-- Cada club es configuración. Toda tabla con datos de un club lleva club_id y RLS.

create extension if not exists btree_gist with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

-- ─── Tipos ───────────────────────────────────────────────────────────────────
create type public.plan_tier as enum ('directa', 'club', 'arena');
create type public.member_role as enum ('owner', 'reception');
create type public.deposit_mode as enum ('fixed', 'percent', 'none');

-- ─── Clubes ──────────────────────────────────────────────────────────────────
create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 1 and 120),
  plan public.plan_tier not null default 'directa',
  timezone text not null default 'America/Merida',
  whatsapp_phone text check (whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'),
  logo_url text,
  primary_color text check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Reglas y dinero del club (1 a 1 con clubs). Solo lo ve su personal.
create table public.club_settings (
  club_id uuid primary key references public.clubs (id) on delete cascade,
  -- P45 / P75: retención distinta por canal; P74 / V24: un solo reintento a la mitad.
  hold_minutes_web smallint not null default 7 check (hold_minutes_web between 1 and 60),
  hold_minutes_reception smallint not null default 15 check (hold_minutes_reception between 1 and 120),
  hold_retry_once boolean not null default true,
  -- P10: calendario
  slot_granularity_minutes smallint not null default 30 check (slot_granularity_minutes in (15, 30, 60)),
  allowed_durations_minutes smallint[] not null default '{60,90,120}',
  buffer_minutes smallint not null default 0 check (buffer_minutes between 0 and 60),
  -- V04: anticipo fijo, porcentual o ninguno
  deposit_mode public.deposit_mode not null default 'fixed',
  deposit_fixed_cents bigint check (deposit_fixed_cents >= 0),
  deposit_percent smallint check (deposit_percent between 1 and 100),
  -- V07: plazo para pagar el anticipo
  deposit_deadline_hours smallint not null default 12 check (deposit_deadline_hours between 1 and 168),
  -- V21 / P72: ventana de «Deshacer»
  undo_seconds smallint not null default 30 check (undo_seconds between 5 and 300),
  -- P76: datos para transferencia y textos de WhatsApp (P69, P81, D-17)
  transfer_instructions text,
  whatsapp_templates jsonb not null default '{}'::jsonb,
  cancellation_policy text,
  updated_at timestamptz not null default now(),
  constraint deposit_config_ok check (
    (deposit_mode = 'fixed' and deposit_fixed_cents is not null)
    or (deposit_mode = 'percent' and deposit_percent is not null)
    or deposit_mode = 'none'
  )
);

-- Personal del club: propietario y recepción (P14).
create table public.club_members (
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create index club_members_user_id_idx on public.club_members (user_id);

-- ─── Instalaciones ───────────────────────────────────────────────────────────
create table public.venues (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  name text not null,
  address text,
  is_active boolean not null default true,
  unique (club_id, id)
);
create index venues_club_id_idx on public.venues (club_id);

create table public.courts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  venue_id uuid not null,
  label text not null,                       -- «03», «Central»…
  is_covered boolean not null default false, -- P54: techada o abierta
  assign_order smallint not null default 0,  -- P47: orden de asignación automática
  is_active boolean not null default true,
  unique (club_id, id),
  unique (venue_id, label),
  -- La cancha pertenece a una sede del mismo club.
  foreign key (club_id, venue_id) references public.venues (club_id, id) on delete cascade
);
create index courts_venue_id_idx on public.courts (venue_id);

-- Horario por día de la semana (0 = domingo). closes_at <= opens_at cruza medianoche.
create table public.opening_hours (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  venue_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  foreign key (club_id, venue_id) references public.venues (club_id, id) on delete cascade
);
create index opening_hours_venue_idx on public.opening_hours (venue_id, weekday);

-- Tarifa por franja y duración.
create table public.rates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  venue_id uuid not null,
  name text not null,
  weekdays smallint[] not null check (weekdays <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(weekdays) > 0),
  starts_at time not null,
  ends_at time not null,
  duration_minutes smallint not null check (duration_minutes > 0),
  price_cents bigint not null check (price_cents >= 0),
  foreign key (club_id, venue_id) references public.venues (club_id, id) on delete cascade
);
create index rates_venue_idx on public.rates (venue_id);

-- ─── Funciones de permisos (esquema privado, no expuesto por la API) ─────────
create or replace function private.is_club_member(p_club_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_members m
    where m.club_id = p_club_id and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_club_owner(p_club_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_members m
    where m.club_id = p_club_id and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

revoke execute on function private.is_club_member(uuid), private.is_club_owner(uuid) from public;
-- anon puede llamarlas (devuelven false sin sesión); el esquema private no se expone por la API.
grant execute on function private.is_club_member(uuid), private.is_club_owner(uuid) to anon, authenticated;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
alter table public.clubs enable row level security;
alter table public.club_settings enable row level security;
alter table public.club_members enable row level security;
alter table public.venues enable row level security;
alter table public.courts enable row level security;
alter table public.opening_hours enable row level security;
alter table public.rates enable row level security;

-- Catálogo público (lo que la página de reservas necesita): solo clubes activos.
create policy clubs_public_read on public.clubs for select to anon, authenticated
  using (is_active or (select private.is_club_member(id)));
create policy venues_public_read on public.venues for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active) or (select private.is_club_member(club_id)));
create policy courts_public_read on public.courts for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active) or (select private.is_club_member(club_id)));
create policy hours_public_read on public.opening_hours for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active) or (select private.is_club_member(club_id)));
create policy rates_public_read on public.rates for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active) or (select private.is_club_member(club_id)));

-- Reglas internas: solo personal del club.
create policy settings_member_read on public.club_settings for select to authenticated
  using ((select private.is_club_member(club_id)));

-- Personal: cada quien ve a su equipo.
create policy members_member_read on public.club_members for select to authenticated
  using ((select private.is_club_member(club_id)));

-- Escritura de configuración: solo el propietario de ese club.
create policy clubs_owner_update on public.clubs for update to authenticated
  using ((select private.is_club_owner(id))) with check ((select private.is_club_owner(id)));
create policy settings_owner_update on public.club_settings for update to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));

create policy venues_owner_write on public.venues for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy courts_owner_write on public.courts for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy hours_owner_write on public.opening_hours for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy rates_owner_write on public.rates for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));

-- Alta de clubes y de personal: solo con la llave de servicio (proceso de alta), no desde la app.
revoke insert, delete on public.clubs, public.club_settings, public.club_members from anon, authenticated;
revoke update on public.club_members from anon, authenticated;
revoke insert, update, delete on public.venues, public.courts, public.opening_hours, public.rates from anon;
revoke update, insert, delete on public.clubs, public.club_settings from anon;
