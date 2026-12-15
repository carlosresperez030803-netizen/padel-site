-- Bloque 7 · Planes Club y Arena (anexo B) sobre la misma agenda (D-18, punto 6 de la sección 02).
-- Cada función se enciende por el plan del club, nunca por el nombre del club.
--   Club:  elegir cancha, equipo con inventario y clases con profesor.
--   Arena: lo de Club más torneos por parejas con categoría y cupo.

-- ─── Identidad y ficha de cancha (D-18, P54) ────────────────────────────────
alter table public.clubs
  add column tagline text check (length(tagline) <= 120),
  add column accent_color text check (accent_color ~ '^#[0-9a-fA-F]{6}$');
alter table public.courts
  add column description text check (length(description) <= 160);
-- Equipo rentado: se suma al total, no al anticipo (V05).
alter table public.bookings
  add column extras_cents bigint not null default 0 check (extras_cents >= 0);

create or replace function private.plan_allows(p_club_id uuid, p_feature text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case p_feature
      when 'court_choice' then c.plan in ('club', 'arena')
      when 'equipment'    then c.plan in ('club', 'arena')
      when 'classes'      then c.plan in ('club', 'arena')
      when 'tournaments'  then c.plan = 'arena'
      else false end
    from public.clubs c where c.id = p_club_id
  ), false);
$$;
revoke execute on function private.plan_allows(uuid, text) from public;
grant execute on function private.plan_allows(uuid, text) to anon, authenticated;

-- ─── Equipo con inventario ──────────────────────────────────────────────────
create table public.equipment_items (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  price_cents bigint not null check (price_cents >= 0),
  stock smallint not null check (stock between 0 and 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (club_id, id)
);
create index equipment_items_club_idx on public.equipment_items (club_id);

create table public.booking_equipment (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  club_id uuid not null,
  item_id uuid not null,
  quantity smallint not null check (quantity between 1 and 8),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  primary key (booking_id, item_id),
  foreign key (club_id, item_id) references public.equipment_items (club_id, id)
);
create index booking_equipment_item_idx on public.booking_equipment (item_id);
create index booking_equipment_club_idx on public.booking_equipment (club_id);

alter table public.equipment_items enable row level security;
alter table public.booking_equipment enable row level security;

create policy equipment_public_read on public.equipment_items for select to anon, authenticated
  using ((exists (select 1 from public.clubs c where c.id = club_id and c.is_active) and is_active)
         or (select private.is_club_member(club_id)));
create policy equipment_owner_write on public.equipment_items for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy booking_equipment_member_read on public.booking_equipment for select to authenticated
  using ((select private.is_club_member(club_id)));
revoke insert, update, delete on public.equipment_items from anon;
revoke insert, update, delete on public.booking_equipment from anon, authenticated;

-- Piezas libres de un artículo en un intervalo: inventario menos lo rentado en reservas que se traslapan.
create or replace function private.equipment_free(p_item_id uuid, p_range tstzrange, p_exclude_booking uuid default null)
returns int
language sql stable
set search_path = ''
as $$
  select (i.stock - coalesce((
    select sum(be.quantity) from public.booking_equipment be
    join public.bookings b on b.id = be.booking_id
    where be.item_id = p_item_id
      and b.id is distinct from p_exclude_booking
      and private.booking_occupies(b.status, b.hold_expires_at)
      and b.occupied && p_range
  ), 0))::int
  from public.equipment_items i where i.id = p_item_id;
$$;
revoke execute on function private.equipment_free(uuid, tstzrange, uuid) from public;

-- API: equipo disponible para la cancha que tengo retenida.
create or replace function public.hold_equipment(p_hold_id uuid, p_hold_token uuid)
returns table (item_id uuid, name text, price_cents bigint, free int)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings b
  where b.id = p_hold_id and b.hold_token_hash = extensions.digest(p_hold_token::text, 'sha256') and b.status = 'hold';
  if not found then
    raise exception 'hold_not_available' using errcode = 'P0001';
  end if;
  if not private.plan_allows(v_b.club_id, 'equipment') then
    return;
  end if;
  return query
    select i.id, i.name, i.price_cents, greatest(0, private.equipment_free(i.id, v_b.occupied, v_b.id))
    from public.equipment_items i
    where i.club_id = v_b.club_id and i.is_active
    order by i.name;
end;
$$;

-- API: confirmar la retención con equipo. El inventario se bloquea fila por fila para que dos
-- jugadores no se lleven la última pala al mismo tiempo.
create or replace function public.submit_hold_with_equipment(
  p_hold_id uuid, p_hold_token uuid, p_player_name text, p_player_phone text, p_items jsonb
)
returns table (folio text, public_token uuid)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_item public.equipment_items;
  v_qty int;
  v_extras bigint := 0;
  v_folio text;
  v_token uuid;
begin
  select * into v_b from public.bookings b
  where b.id = p_hold_id and b.hold_token_hash = extensions.digest(p_hold_token::text, 'sha256')
  for update;
  if not found or v_b.status <> 'hold' then
    raise exception 'hold_not_available' using errcode = 'P0001';
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    if not private.plan_allows(v_b.club_id, 'equipment') then
      raise exception 'feature_not_in_plan' using errcode = '42501';
    end if;
    if jsonb_array_length(p_items) > 10 then
      raise exception 'too_many_items' using errcode = '22023';
    end if;
    for v_item in
      select i.* from public.equipment_items i
      where i.club_id = v_b.club_id and i.is_active
        and i.id in (select (e ->> 'item_id')::uuid from jsonb_array_elements(p_items) e)
      order by i.id
      for update
    loop
      select coalesce(sum((e ->> 'quantity')::int), 0) into v_qty
      from jsonb_array_elements(p_items) e where (e ->> 'item_id')::uuid = v_item.id;
      if v_qty < 1 or v_qty > 8 then
        raise exception 'invalid_quantity' using errcode = '22023';
      end if;
      if private.equipment_free(v_item.id, v_b.occupied, v_b.id) < v_qty then
        raise exception 'equipment_unavailable' using errcode = 'P0001';
      end if;
      insert into public.booking_equipment (booking_id, club_id, item_id, quantity, unit_price_cents)
      values (v_b.id, v_b.club_id, v_item.id, v_qty, v_item.price_cents);
      v_extras := v_extras + v_qty * v_item.price_cents;
    end loop;
    if (select count(*) from public.booking_equipment be where be.booking_id = v_b.id)
       <> (select count(distinct e ->> 'item_id') from jsonb_array_elements(p_items) e) then
      raise exception 'equipment_not_found' using errcode = 'P0002';
    end if;
  end if;

  -- El anticipo se calcula sobre la renta; el equipo va al saldo (V05).
  select s.folio, s.public_token into v_folio, v_token
  from public.submit_hold(p_hold_id, p_hold_token, p_player_name, p_player_phone) s;

  if v_extras > 0 then
    update public.bookings
       set price_cents = price_cents + v_extras, extras_cents = v_extras, updated_at = now()
     where id = v_b.id;
  end if;
  return query select v_folio, v_token;
end;
$$;

-- API: equipo del folio (sin datos personales).
create or replace function public.get_folio_equipment(p_public_token uuid)
returns table (name text, quantity smallint, unit_price_cents bigint)
language sql stable security definer
set search_path = ''
as $$
  select i.name, be.quantity, be.unit_price_cents
  from public.bookings b
  join public.booking_equipment be on be.booking_id = b.id
  join public.equipment_items i on i.id = be.item_id
  where b.public_token_hash = extensions.digest(p_public_token::text, 'sha256')
  order by i.name;
$$;

-- ─── Disponibilidad por cancha (Club y Arena eligen cancha; Arena la ve en el mapa) ──
create or replace function public.court_availability(p_venue_id uuid, p_date date, p_duration_minutes int)
returns table (starts_at timestamptz, court_id uuid, is_free boolean, price_cents bigint)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_club uuid;
  v_settings public.club_settings;
begin
  select c.timezone, c.id into v_tz, v_club
  from public.venues v join public.clubs c on c.id = v.club_id
  where v.id = p_venue_id and v.is_active and c.is_active;
  if not found then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;
  if not private.plan_allows(v_club, 'court_choice') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  select s.* into v_settings from public.club_settings s where s.club_id = v_club;
  if not (p_duration_minutes = any (v_settings.allowed_durations_minutes)) then
    raise exception 'duration_not_allowed' using errcode = '22023';
  end if;

  return query
  with windows as (
    select (p_date + h.opens_at) as w_open,
           (p_date + h.closes_at
             + case when h.closes_at <= h.opens_at then interval '1 day' else interval '0' end) as w_close
    from public.opening_hours h
    where h.venue_id = p_venue_id and h.weekday = extract(dow from p_date)::int
  ),
  slots as (
    select (gs at time zone v_tz) as s_start
    from windows w,
         generate_series(w.w_open, w.w_close - make_interval(mins => p_duration_minutes),
                         make_interval(mins => v_settings.slot_granularity_minutes)) as gs
  )
  select s.s_start, c.id,
         not exists (
           select 1 from public.bookings b
           where b.court_id = c.id
             and private.booking_occupies(b.status, b.hold_expires_at)
             and b.occupied && tstzrange(s.s_start,
                   s.s_start + make_interval(mins => p_duration_minutes + v_settings.buffer_minutes), '[)')
         ),
         private.slot_price(p_venue_id, s.s_start, p_duration_minutes)
  from slots s
  cross join public.courts c
  where c.venue_id = p_venue_id and c.is_active and s.s_start > now()
  order by s.s_start, c.assign_order, c.label;
end;
$$;

-- ─── Clases con profesor ────────────────────────────────────────────────────
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  venue_id uuid not null,
  court_id uuid,
  title text not null check (length(title) between 2 and 60),
  coach text not null check (length(coach) between 2 and 60),
  level text check (length(level) <= 40),
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  duration_minutes smallint not null check (duration_minutes between 30 and 180),
  capacity smallint not null check (capacity between 1 and 16),
  price_cents bigint not null check (price_cents >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (club_id, id),
  foreign key (club_id, venue_id) references public.venues (club_id, id) on delete cascade,
  foreign key (club_id, court_id) references public.courts (club_id, id)
);
create index classes_club_idx on public.classes (club_id);

create table public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  class_id uuid not null,
  session_date date not null,
  player_name text not null check (length(player_name) between 2 and 80),
  player_phone text not null check (player_phone ~ '^\+[1-9][0-9]{7,14}$'),
  code text not null,
  status text not null default 'enrolled' check (status in ('enrolled', 'cancelled')),
  created_at timestamptz not null default now(),
  foreign key (club_id, class_id) references public.classes (club_id, id) on delete cascade
);
create index class_enrollments_class_idx on public.class_enrollments (class_id, session_date);
create index class_enrollments_club_idx on public.class_enrollments (club_id);
create unique index class_enrollments_once on public.class_enrollments (class_id, session_date, player_phone)
  where status = 'enrolled';

alter table public.classes enable row level security;
alter table public.class_enrollments enable row level security;
create policy classes_public_read on public.classes for select to anon, authenticated
  using ((exists (select 1 from public.clubs c where c.id = club_id and c.is_active) and is_active)
         or (select private.is_club_member(club_id)));
create policy classes_owner_write on public.classes for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy enrollments_member_read on public.class_enrollments for select to authenticated
  using ((select private.is_club_member(club_id)));
revoke insert, update, delete on public.classes from anon;
revoke insert, update, delete on public.class_enrollments from anon, authenticated;

-- API: próximas sesiones con lugares libres (sin nombres).
create or replace function public.class_sessions(p_club_id uuid, p_days int default 14)
returns table (class_id uuid, session_date date, starts_at timestamptz, spots_left int)
language sql stable security definer
set search_path = ''
as $$
  select k.id, d::date,
         ((d::date + k.starts_at) at time zone c.timezone),
         (k.capacity - (select count(*) from public.class_enrollments e
                         where e.class_id = k.id and e.session_date = d::date and e.status = 'enrolled'))::int
  from public.classes k
  join public.clubs c on c.id = k.club_id and c.is_active
  cross join generate_series((now() at time zone c.timezone)::date,
                             (now() at time zone c.timezone)::date + least(greatest(p_days, 1), 60) - 1,
                             interval '1 day') d
  where k.club_id = p_club_id and k.is_active
    and extract(dow from d)::int = k.weekday
    and ((d::date + k.starts_at) at time zone c.timezone) > now()
    and private.plan_allows(k.club_id, 'classes')
  order by 3, k.title;
$$;

create or replace function public.enroll_class(p_class_id uuid, p_session_date date, p_player_name text, p_player_phone text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_k public.classes;
  v_tz text;
  v_code text;
begin
  select * into v_k from public.classes k where k.id = p_class_id and k.is_active for update;
  if not found then
    raise exception 'class_not_found' using errcode = 'P0002';
  end if;
  if not private.plan_allows(v_k.club_id, 'classes') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  select c.timezone into v_tz from public.clubs c where c.id = v_k.club_id and c.is_active;
  if v_tz is null then
    raise exception 'class_not_found' using errcode = 'P0002';
  end if;
  if extract(dow from p_session_date)::int <> v_k.weekday
     or ((p_session_date + v_k.starts_at) at time zone v_tz) <= now()
     or p_session_date > (now() at time zone v_tz)::date + 60 then
    raise exception 'session_not_available' using errcode = '22023';
  end if;
  if p_player_name is null or length(btrim(p_player_name)) < 2 then
    raise exception 'name_required' using errcode = '22023';
  end if;
  if (select count(*) from public.class_enrollments e
      where e.class_id = v_k.id and e.session_date = p_session_date and e.status = 'enrolled') >= v_k.capacity then
    raise exception 'class_full' using errcode = 'P0001';
  end if;
  v_code := 'C' || private.new_folio();
  insert into public.class_enrollments (club_id, class_id, session_date, player_name, player_phone, code)
  values (v_k.club_id, v_k.id, p_session_date, btrim(p_player_name), p_player_phone, v_code);
  return v_code;
exception when unique_violation then
  raise exception 'already_enrolled' using errcode = 'P0001';
end;
$$;

create or replace function public.cancel_enrollment(p_enrollment_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_club uuid;
begin
  select club_id into v_club from public.class_enrollments where id = p_enrollment_id;
  if v_club is null or not private.is_club_member(v_club) then
    raise exception 'enrollment_not_found' using errcode = 'P0002';
  end if;
  update public.class_enrollments set status = 'cancelled' where id = p_enrollment_id;
end;
$$;

-- ─── Torneos por parejas con categoría y cupo (solo Arena) ──────────────────
create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  name text not null check (length(name) between 3 and 80),
  starts_on date not null,
  description text check (length(description) <= 300),
  entry_cents bigint not null default 0 check (entry_cents >= 0),
  registration_open boolean not null default true,
  created_at timestamptz not null default now(),
  unique (club_id, id)
);
create index tournaments_club_idx on public.tournaments (club_id, starts_on);

create table public.tournament_categories (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  tournament_id uuid not null,
  name text not null check (length(name) between 1 and 40),
  capacity smallint not null check (capacity between 2 and 64),
  unique (club_id, id),
  unique (tournament_id, name),
  foreign key (club_id, tournament_id) references public.tournaments (club_id, id) on delete cascade
);
create index tournament_categories_club_idx on public.tournament_categories (club_id);

create table public.tournament_entries (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  category_id uuid not null,
  player1 text not null check (length(player1) between 2 and 80),
  player2 text not null check (length(player2) between 2 and 80),
  contact_phone text not null check (contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  code text not null,
  paid boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (club_id, category_id) references public.tournament_categories (club_id, id) on delete cascade
);
create index tournament_entries_category_idx on public.tournament_entries (category_id);
create index tournament_entries_club_idx on public.tournament_entries (club_id);

alter table public.tournaments enable row level security;
alter table public.tournament_categories enable row level security;
alter table public.tournament_entries enable row level security;
create policy tournaments_public_read on public.tournaments for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active) or (select private.is_club_member(club_id)));
create policy categories_public_read on public.tournament_categories for select to anon, authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and c.is_active) or (select private.is_club_member(club_id)));
create policy tournaments_owner_write on public.tournaments for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy categories_owner_write on public.tournament_categories for all to authenticated
  using ((select private.is_club_owner(club_id))) with check ((select private.is_club_owner(club_id)));
create policy entries_member_read on public.tournament_entries for select to authenticated
  using ((select private.is_club_member(club_id)));
revoke insert, update, delete on public.tournaments, public.tournament_categories from anon;
revoke insert, update, delete on public.tournament_entries from anon, authenticated;

-- API: cupos por categoría (sin nombres).
create or replace function public.tournament_board(p_club_id uuid)
returns table (tournament_id uuid, category_id uuid, category text, capacity int, taken int)
language sql stable security definer
set search_path = ''
as $$
  select t.id, k.id, k.name, k.capacity::int,
         (select count(*) from public.tournament_entries e where e.category_id = k.id)::int
  from public.tournaments t
  join public.tournament_categories k on k.tournament_id = t.id
  join public.clubs c on c.id = t.club_id and c.is_active
  where t.club_id = p_club_id and private.plan_allows(t.club_id, 'tournaments')
  order by t.starts_on, k.name;
$$;

create or replace function public.register_pair(p_category_id uuid, p_player1 text, p_player2 text, p_contact_phone text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_k public.tournament_categories;
  v_t public.tournaments;
  v_code text;
begin
  select * into v_k from public.tournament_categories where id = p_category_id for update;
  if not found then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
  select * into v_t from public.tournaments where id = v_k.tournament_id;
  if not private.plan_allows(v_t.club_id, 'tournaments')
     or not exists (select 1 from public.clubs c where c.id = v_t.club_id and c.is_active) then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  if not v_t.registration_open or v_t.starts_on < (now() at time zone (select c.timezone from public.clubs c where c.id = v_t.club_id))::date then
    raise exception 'registration_closed' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_player1, ''))) < 2 or length(btrim(coalesce(p_player2, ''))) < 2 then
    raise exception 'names_required' using errcode = '22023';
  end if;
  if (select count(*) from public.tournament_entries e where e.category_id = v_k.id) >= v_k.capacity then
    raise exception 'category_full' using errcode = 'P0001';
  end if;
  v_code := 'T' || private.new_folio();
  insert into public.tournament_entries (club_id, category_id, player1, player2, contact_phone, code)
  values (v_k.club_id, v_k.id, btrim(p_player1), btrim(p_player2), p_contact_phone, v_code);
  return v_code;
end;
$$;

create or replace function public.set_entry_paid(p_entry_id uuid, p_paid boolean)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_club uuid;
begin
  select club_id into v_club from public.tournament_entries where id = p_entry_id;
  if v_club is null or not private.is_club_member(v_club) then
    raise exception 'entry_not_found' using errcode = 'P0002';
  end if;
  update public.tournament_entries set paid = p_paid where id = p_entry_id;
end;
$$;

-- ─── Datos públicos del club: identidad completa ───────────────────────────
drop function public.get_public_club(text);
create function public.get_public_club(p_slug text)
returns table (
  club_id uuid, name text, plan public.plan_tier, timezone text, city text,
  logo_url text, primary_color text, accent_color text, tagline text, whatsapp_phone text,
  venue_id uuid, venue_name text,
  allowed_durations_minutes smallint[], deposit_mode public.deposit_mode,
  deposit_fixed_cents bigint, deposit_percent smallint,
  hold_minutes_web smallint, cancellation_policy text
)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.plan, c.timezone, c.city, c.logo_url, c.primary_color, c.accent_color, c.tagline, c.whatsapp_phone,
         v.id, v.name,
         s.allowed_durations_minutes, s.deposit_mode, s.deposit_fixed_cents, s.deposit_percent,
         s.hold_minutes_web, s.cancellation_policy
  from public.clubs c
  join public.club_settings s on s.club_id = c.id
  join public.venues v on v.club_id = c.id and v.is_active
  where c.slug = p_slug and c.is_active
  order by v.name;
$$;

-- ─── Permisos de ejecución ──────────────────────────────────────────────────
revoke execute on function public.get_public_club(text) from public;
revoke execute on function public.hold_equipment(uuid, uuid) from public;
revoke execute on function public.submit_hold_with_equipment(uuid, uuid, text, text, jsonb) from public;
revoke execute on function public.get_folio_equipment(uuid) from public;
revoke execute on function public.court_availability(uuid, date, int) from public;
revoke execute on function public.class_sessions(uuid, int) from public;
revoke execute on function public.enroll_class(uuid, date, text, text) from public;
revoke execute on function public.cancel_enrollment(uuid) from public;
revoke execute on function public.tournament_board(uuid) from public;
revoke execute on function public.register_pair(uuid, text, text, text) from public;
revoke execute on function public.set_entry_paid(uuid, boolean) from public;
grant execute on function public.get_public_club(text) to anon, authenticated;
grant execute on function public.hold_equipment(uuid, uuid) to anon, authenticated;
grant execute on function public.submit_hold_with_equipment(uuid, uuid, text, text, jsonb) to anon, authenticated;
grant execute on function public.get_folio_equipment(uuid) to anon, authenticated;
grant execute on function public.court_availability(uuid, date, int) to anon, authenticated;
grant execute on function public.class_sessions(uuid, int) to anon, authenticated;
grant execute on function public.enroll_class(uuid, date, text, text) to anon, authenticated;
grant execute on function public.cancel_enrollment(uuid) to authenticated;
grant execute on function public.tournament_board(uuid) to anon, authenticated;
grant execute on function public.register_pair(uuid, text, text, text) to anon, authenticated;
grant execute on function public.set_entry_paid(uuid, boolean) to authenticated;
