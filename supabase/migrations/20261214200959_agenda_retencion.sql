-- Bloque 2 · Agenda compartida y retención con contador (P45, P74, P47, P80, P10)
-- La base de datos garantiza cero empalmes con una restricción de exclusión.

create extension if not exists pgcrypto with schema extensions;

-- Estados del anexo A. 'released' es interno: una retención que terminó sin
-- convertirse en reserva (P67: no se crea una reserva «vencida» por eso).
create type public.booking_status as enum (
  'hold',        -- En retención (minutos, con contador)
  'reserved',    -- Apartada (espera anticipo)
  'confirmed',   -- Confirmada
  'displaced',   -- Desplazada
  'in_review',   -- En revisión (P73)
  'expired',     -- Vencida (no llegó el anticipo)
  'cancelled',   -- Cancelada
  'completed',   -- Finalizada
  'no_show',     -- Inasistencia
  'released'     -- Retención liberada (interno)
);

create type public.payment_status as enum (
  'not_required', 'pending', 'deposit_received', 'paid', 'to_review',
  'refunded_partial', 'refunded', 'credit'
);

create type public.booking_channel as enum ('web', 'reception');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  venue_id uuid not null,
  court_id uuid not null,
  channel public.booking_channel not null,
  status public.booking_status not null default 'hold',
  payment_status public.payment_status not null default 'pending',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- Intervalo que ocupa la cancha: [inicio, fin + preparación). Incluye inicio, excluye fin (P10).
  occupied tstzrange not null,
  price_cents bigint not null check (price_cents >= 0),
  -- Retención (P45 / P74)
  hold_expires_at timestamptz,
  hold_retry_used boolean not null default false,
  hold_token_hash bytea,           -- sha256 del token que solo conoce quien retuvo
  release_reason text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (status <> 'hold' or (hold_expires_at is not null and hold_token_hash is not null)),
  foreign key (club_id, venue_id) references public.venues (club_id, id),
  foreign key (club_id, court_id) references public.courts (club_id, id),
  -- Cero empalmes: dos ocupaciones activas de la misma cancha no se pueden traslapar.
  constraint bookings_no_overlap exclude using gist (
    court_id with =,
    occupied with &&
  ) where (status in ('hold', 'reserved', 'confirmed', 'displaced', 'in_review'))
);

create index bookings_club_starts_idx on public.bookings (club_id, starts_at);
create index bookings_court_idx on public.bookings (court_id);
create index bookings_active_holds_idx on public.bookings (hold_expires_at) where status = 'hold';

alter table public.bookings enable row level security;

-- Personal del club ve su agenda, incluidas retenciones con su tiempo restante (P66).
create policy bookings_member_read on public.bookings for select to authenticated
  using ((select private.is_club_member(club_id)));
-- Nadie escribe directo: todo cambio pasa por funciones transaccionales.
revoke insert, update, delete on public.bookings from anon, authenticated;

-- ─── Utilidades internas ─────────────────────────────────────────────────────

-- ¿Ocupa la cancha ahora? Una retención vencida ya no ocupa (aunque aún no se haya marcado).
create or replace function private.booking_occupies(p_status public.booking_status, p_hold_expires_at timestamptz)
returns boolean
language sql stable
set search_path = ''
as $$
  select p_status in ('reserved', 'confirmed', 'displaced', 'in_review')
      or (p_status = 'hold' and p_hold_expires_at > now());
$$;

-- Valida horario de apertura, granularidad, duración y tarifa. Devuelve el precio.
create or replace function private.slot_price(
  p_venue_id uuid, p_starts_at timestamptz, p_duration_minutes int
)
returns bigint
language plpgsql stable
set search_path = ''
as $$
declare
  v_club_id uuid;
  v_tz text;
  v_settings public.club_settings;
  v_local_start timestamp;
  v_local_end timestamp;
  v_price bigint;
begin
  select v.club_id, c.timezone into v_club_id, v_tz
  from public.venues v join public.clubs c on c.id = v.club_id
  where v.id = p_venue_id and v.is_active and c.is_active;
  if not found then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;

  select * into v_settings from public.club_settings where club_id = v_club_id;

  if not (p_duration_minutes = any (v_settings.allowed_durations_minutes)) then
    raise exception 'duration_not_allowed' using errcode = '22023';
  end if;

  v_local_start := p_starts_at at time zone v_tz;
  v_local_end := v_local_start + make_interval(mins => p_duration_minutes);

  if extract(second from v_local_start) <> 0
     or (extract(hour from v_local_start) * 60 + extract(minute from v_local_start))::int
        % v_settings.slot_granularity_minutes <> 0 then
    raise exception 'start_not_on_grid' using errcode = '22023';
  end if;

  -- Dentro de un horario de apertura (el del mismo día o el del día anterior si cruza medianoche).
  if not exists (
    select 1
    from (values (v_local_start::date), (v_local_start::date - 1)) as d(day)
    join public.opening_hours h
      on h.venue_id = p_venue_id and h.weekday = extract(dow from d.day)::int
    where v_local_start >= d.day + h.opens_at
      and v_local_end <= d.day + h.closes_at
                         + case when h.closes_at <= h.opens_at then interval '1 day' else interval '0' end
  ) then
    raise exception 'outside_opening_hours' using errcode = '22023';
  end if;

  select r.price_cents into v_price
  from public.rates r
  where r.venue_id = p_venue_id
    and r.duration_minutes = p_duration_minutes
    and extract(dow from v_local_start)::smallint = any (r.weekdays)
    and v_local_start::time >= r.starts_at
    and v_local_start::time < r.ends_at
  order by r.price_cents desc
  limit 1;

  if v_price is null then
    raise exception 'no_rate' using errcode = '22023';
  end if;

  return v_price;
end;
$$;

-- Marca como liberadas las retenciones vencidas que se traslapan con un intervalo.
create or replace function private.release_expired_holds(p_venue_id uuid, p_range tstzrange)
returns void
language sql
set search_path = ''
as $$
  update public.bookings
     set status = 'released', release_reason = 'expired', updated_at = now()
   where venue_id = p_venue_id
     and status = 'hold'
     and hold_expires_at <= now()
     and occupied && p_range;
$$;

-- ─── API: retener cancha (P45) ───────────────────────────────────────────────
-- Web: asigna la primera cancha libre por orden del club (P47).
-- Recepción: requiere ser personal del club y puede elegir cancha (P80).
-- Quien llega primero gana; el otro recibe 'no_court_available' (P26).
-- Pendiente para la auditoría: limitar retenciones web por IP en la capa de la app.
create or replace function public.create_hold(
  p_venue_id uuid,
  p_starts_at timestamptz,
  p_duration_minutes int,
  p_channel public.booking_channel default 'web',
  p_court_id uuid default null
)
returns table (
  hold_id uuid, hold_token uuid, court_id uuid, court_label text,
  expires_at timestamptz, price_cents bigint
)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_club public.clubs;
  v_settings public.club_settings;
  v_price bigint;
  v_range tstzrange;
  v_expires timestamptz;
  v_token uuid := gen_random_uuid();
  v_court record;
  v_id uuid;
begin
  select c.* into v_club
  from public.venues v join public.clubs c on c.id = v.club_id
  where v.id = p_venue_id;
  if not found then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;

  if p_channel = 'reception' and not private.is_club_member(v_club.id) then
    raise exception 'not_club_staff' using errcode = '42501';
  end if;
  -- En la web de Directa el jugador no elige cancha (P47).
  if p_channel = 'web' and v_club.plan = 'directa' then
    p_court_id := null;
  end if;

  if p_starts_at <= now() then
    raise exception 'start_in_past' using errcode = '22023';
  end if;

  v_price := private.slot_price(p_venue_id, p_starts_at, p_duration_minutes);
  select * into v_settings from public.club_settings where club_id = v_club.id;

  v_range := tstzrange(
    p_starts_at,
    p_starts_at + make_interval(mins => p_duration_minutes + v_settings.buffer_minutes),
    '[)'
  );
  v_expires := now() + make_interval(mins => case p_channel
    when 'web' then v_settings.hold_minutes_web
    else v_settings.hold_minutes_reception end);

  perform private.release_expired_holds(p_venue_id, v_range);

  for v_court in
    select c.id, c.label from public.courts c
    where c.venue_id = p_venue_id and c.is_active
      and (p_court_id is null or c.id = p_court_id)
    order by c.assign_order, c.label
  loop
    begin
      insert into public.bookings (
        club_id, venue_id, court_id, channel, status, payment_status,
        starts_at, ends_at, occupied, price_cents,
        hold_expires_at, hold_token_hash, created_by
      ) values (
        v_club.id, p_venue_id, v_court.id, p_channel, 'hold', 'pending',
        p_starts_at, p_starts_at + make_interval(mins => p_duration_minutes), v_range, v_price,
        v_expires, extensions.digest(v_token::text, 'sha256'), auth.uid()
      ) returning id into v_id;

      return query select v_id, v_token, v_court.id, v_court.label, v_expires, v_price;
      return;
    exception when exclusion_violation then
      -- Ocupada: probar la siguiente cancha.
    end;
  end loop;

  raise exception 'no_court_available' using errcode = 'P0001';
end;
$$;

-- ─── API: reintento único al vencer el contador (P74, V24) ───────────────────
-- Si la retención venció y nadie tomó la cancha, se retiene otra vez por la mitad
-- del plazo del canal. Solo una vez. Si otra persona la tomó, falla y se ofrecen alternativas.
create or replace function public.retry_hold(p_hold_id uuid, p_hold_token uuid)
returns timestamptz
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_settings public.club_settings;
  v_expires timestamptz;
begin
  select * into v_b from public.bookings
  where id = p_hold_id and hold_token_hash = extensions.digest(p_hold_token::text, 'sha256')
  for update;

  if not found or v_b.status <> 'hold' then
    raise exception 'hold_not_available' using errcode = 'P0001';
  end if;
  if v_b.hold_retry_used then
    raise exception 'hold_retry_used' using errcode = 'P0001';
  end if;
  if v_b.hold_expires_at > now() then
    raise exception 'hold_still_active' using errcode = 'P0001';
  end if;

  select * into v_settings from public.club_settings where club_id = v_b.club_id;
  v_expires := now() + make_interval(secs => 30 * case v_b.channel
    when 'web' then v_settings.hold_minutes_web
    else v_settings.hold_minutes_reception end);

  -- La fila sigue en 'hold', así que la restricción de exclusión garantiza que nadie la tomó.
  update public.bookings
     set hold_expires_at = v_expires, hold_retry_used = true, updated_at = now()
   where id = v_b.id;

  return v_expires;
end;
$$;

-- ─── API: liberar una retención (jugador sale o se corta la llamada) ─────────
create or replace function public.release_hold(p_hold_id uuid, p_hold_token uuid default null)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_hold_id for update;

  if not found or v_b.status <> 'hold' then
    raise exception 'hold_not_available' using errcode = 'P0001';
  end if;
  if not (
    (p_hold_token is not null and v_b.hold_token_hash = extensions.digest(p_hold_token::text, 'sha256'))
    or private.is_club_member(v_b.club_id)
  ) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  update public.bookings
     set status = 'released', release_reason = 'abandoned', updated_at = now()
   where id = v_b.id;
end;
$$;

-- ─── API: horarios disponibles de un día (solo conteos, sin datos personales) ─
create or replace function public.available_slots(
  p_venue_id uuid, p_date date, p_duration_minutes int
)
returns table (starts_at timestamptz, free_courts int, price_cents bigint)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_settings public.club_settings;
begin
  select c.timezone into v_tz
  from public.venues v join public.clubs c on c.id = v.club_id
  where v.id = p_venue_id and v.is_active and c.is_active;
  if not found then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;
  select s.* into v_settings
  from public.club_settings s join public.venues v on v.club_id = s.club_id
  where v.id = p_venue_id;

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
         generate_series(
           w.w_open,
           w.w_close - make_interval(mins => p_duration_minutes),
           make_interval(mins => v_settings.slot_granularity_minutes)
         ) as gs
  )
  select s.s_start,
         (select count(*)::int from public.courts c
           where c.venue_id = p_venue_id and c.is_active
             and not exists (
               select 1 from public.bookings b
               where b.court_id = c.id
                 and private.booking_occupies(b.status, b.hold_expires_at)
                 and b.occupied && tstzrange(
                       s.s_start,
                       s.s_start + make_interval(mins => p_duration_minutes + v_settings.buffer_minutes),
                       '[)')
             )),
         (select r.price_cents from public.rates r
           where r.venue_id = p_venue_id
             and r.duration_minutes = p_duration_minutes
             and extract(dow from (s.s_start at time zone v_tz))::smallint = any (r.weekdays)
             and (s.s_start at time zone v_tz)::time >= r.starts_at
             and (s.s_start at time zone v_tz)::time < r.ends_at
           order by r.price_cents desc limit 1)
  from slots s
  where s.s_start > now()
  order by s.s_start;
end;
$$;

-- Permisos de ejecución: solo las funciones de la API.
revoke execute on function private.booking_occupies(public.booking_status, timestamptz) from public;
revoke execute on function private.slot_price(uuid, timestamptz, int) from public;
revoke execute on function private.release_expired_holds(uuid, tstzrange) from public;
grant execute on function private.booking_occupies(public.booking_status, timestamptz) to anon, authenticated;

revoke execute on function public.create_hold(uuid, timestamptz, int, public.booking_channel, uuid) from public;
revoke execute on function public.retry_hold(uuid, uuid) from public;
revoke execute on function public.release_hold(uuid, uuid) from public;
revoke execute on function public.available_slots(uuid, date, int) from public;
grant execute on function public.create_hold(uuid, timestamptz, int, public.booking_channel, uuid) to anon, authenticated;
grant execute on function public.retry_hold(uuid, uuid) to anon, authenticated;
grant execute on function public.release_hold(uuid, uuid) to anon, authenticated;
grant execute on function public.available_slots(uuid, date, int) to anon, authenticated;
