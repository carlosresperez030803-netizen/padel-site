-- Turnos fijos (P14 en todos los planes) y su solicitud en línea con aprobación (P49, Club y Arena).
--
-- Un turno fijo activo genera reservas confirmadas para las próximas 8 semanas; el barrido del panel
-- extiende el horizonte. Cada fecha es una reserva normal (folio, cobro, cancelación): si recepción
-- cancela una sola fecha, esa no se vuelve a crear. Si en una fecha la cancha está ocupada o el club
-- cierra, esa fecha se omite y se informa como choque; nunca se desplaza a nadie.
-- Una solicitud en línea no ocupa cancha hasta que recepción la aprueba (anexo A).

create table public.fixed_slots (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  venue_id uuid not null,
  court_id uuid,
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  duration_minutes integer not null check (duration_minutes between 30 and 240),
  player_name text not null check (length(btrim(player_name)) between 2 and 80),
  player_phone text not null check (player_phone ~ '^\+[1-9][0-9]{7,14}$'),
  note text check (note is null or length(note) <= 300),
  status text not null default 'active' check (status in ('requested', 'active', 'paused', 'rejected', 'ended')),
  source text not null check (source in ('reception', 'web')),
  code text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 7)),
  starts_on date not null,
  ends_on date,
  decided_reason text check (decided_reason is null or length(decided_reason) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  decided_at timestamptz,
  decided_by uuid,
  foreign key (club_id, venue_id) references public.venues (club_id, id),
  foreign key (club_id, court_id) references public.courts (club_id, id),
  unique (club_id, code),
  check (status in ('requested', 'rejected') or court_id is not null),
  check (ends_on is null or ends_on >= starts_on)
);
create index fixed_slots_club_idx on public.fixed_slots (club_id, status);

alter table public.fixed_slots enable row level security;
create policy fixed_slots_staff_read on public.fixed_slots for select to authenticated
  using ((select private.is_club_member(club_id)));
-- Sin políticas de escritura: todo cambio pasa por las funciones de abajo.

alter table public.bookings add column fixed_slot_id uuid references public.fixed_slots (id) on delete set null;
create index bookings_fixed_slot_idx on public.bookings (fixed_slot_id) where fixed_slot_id is not null;

-- Club y Arena reciben solicitudes en línea.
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
      when 'fixed_online' then c.plan in ('club', 'arena')
      when 'tournaments'  then c.plan = 'arena'
      else false end
    from public.clubs c where c.id = p_club_id
  ), false);
$$;

-- ─── Generar las fechas de un turno ─────────────────────────────────────────
-- Devuelve las fechas que no se pudieron reservar en el horizonte (choque o club cerrado).
create or replace function private.sync_fixed_slot(p_id uuid)
returns date[]
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s public.fixed_slots;
  v_tz text;
  v_d date;
  v_start timestamptz;
  v_end timestamptz;
  v_price bigint;
  v_folio text;
  v_b public.bookings;
  v_conflicts date[] := '{}';
begin
  select * into v_s from public.fixed_slots where id = p_id;
  select c.timezone into v_tz from public.clubs c where c.id = v_s.club_id;

  -- Fechas futuras que ya no corresponden (pausa, fin o cambio de cancha/hora): se cancelan con motivo.
  for v_b in
    select b.* from public.bookings b
     where b.fixed_slot_id = p_id and b.status in ('reserved', 'confirmed') and b.starts_at > now()
       and (v_s.id is null or v_s.status <> 'active' or b.court_id <> v_s.court_id
            or (v_s.ends_on is not null and (b.starts_at at time zone v_tz)::date > v_s.ends_on)
            or extract(dow from b.starts_at at time zone v_tz)::int <> v_s.weekday
            or (b.starts_at at time zone v_tz)::time <> v_s.starts_at
            or b.ends_at - b.starts_at <> make_interval(mins => v_s.duration_minutes))
     for update
  loop
    perform private.log_event(v_b, 'cancelled', 'cancelled', 'Turno fijo pausado o cambiado');
    update public.bookings set status = 'cancelled', status_reason = 'Turno fijo pausado o cambiado', updated_at = now() where id = v_b.id;
    perform private.recompute_booking(v_b.id);
  end loop;

  if v_s.id is null or v_s.status <> 'active' then
    return v_conflicts;
  end if;

  for v_d in
    select d::date from generate_series(greatest((now() at time zone v_tz)::date, v_s.starts_on),
                                        least((now() at time zone v_tz)::date + 55, coalesce(v_s.ends_on, 'infinity'::date)),
                                        interval '1 day') d
    where extract(dow from d)::int = v_s.weekday
  loop
    v_start := (v_d + v_s.starts_at) at time zone v_tz;
    v_end := v_start + make_interval(mins => v_s.duration_minutes);
    continue when v_start <= now();
    -- Una fecha que ya existe (o que recepción canceló a mano) no se vuelve a crear.
    continue when exists (select 1 from public.bookings b where b.fixed_slot_id = p_id and b.starts_at = v_start
                            and (b.status <> 'cancelled' or b.status_reason is distinct from 'Turno fijo pausado o cambiado'));
    begin
      v_price := private.slot_price(v_s.venue_id, v_start, v_s.duration_minutes);
    exception when sqlstate '22023' or sqlstate 'P0002' then
      v_conflicts := v_conflicts || v_d; -- Club cerrado esa hora, duración ya no permitida o sin tarifa.
      continue;
    end;
    begin
      loop
        v_folio := private.new_folio();
        exit when not exists (select 1 from public.bookings b where b.club_id = v_s.club_id and b.folio = v_folio);
      end loop;
      insert into public.bookings (club_id, venue_id, court_id, channel, status, payment_status, starts_at, ends_at, occupied,
                                   price_cents, player_name, player_phone, folio, public_token_hash, status_reason, fixed_slot_id, created_by)
      values (v_s.club_id, v_s.venue_id, v_s.court_id, 'reception', 'confirmed', 'not_required', v_start, v_end,
              tstzrange(v_start, v_end, '[)'), v_price, v_s.player_name, v_s.player_phone, v_folio,
              extensions.digest(gen_random_uuid()::text, 'sha256'), 'Turno fijo', p_id, coalesce(v_s.decided_by, v_s.created_by));
    exception when exclusion_violation then
      v_conflicts := v_conflicts || v_d; -- Ya hay una reserva o un bloqueo: esa fecha se omite.
    end;
  end loop;
  return v_conflicts;
end;
$$;
revoke execute on function private.sync_fixed_slot(uuid) from public;

-- Fechas del horizonte en que una cancha no está libre para un turno (para elegir cancha al aprobar).
create or replace function private.fixed_slot_busy_dates(p_s public.fixed_slots, p_court_id uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  with tz as (select c.timezone from public.clubs c where c.id = p_s.club_id),
  days as (
    select ((d::date + p_s.starts_at) at time zone (select timezone from tz)) as s
      from generate_series(greatest((now() at time zone (select timezone from tz))::date, p_s.starts_on),
                           (now() at time zone (select timezone from tz))::date + 55, interval '1 day') d
     where extract(dow from d)::int = p_s.weekday
  )
  select count(*)::int from days
   where days.s > now() and exists (
     select 1 from public.bookings b
      where b.court_id = p_court_id
        and b.status in ('hold', 'reserved', 'confirmed', 'in_review', 'blocked')
        and b.occupied && tstzrange(days.s, days.s + make_interval(mins => p_s.duration_minutes), '[)'));
$$;
revoke execute on function private.fixed_slot_busy_dates(public.fixed_slots, uuid) from public;

-- ─── API: recepción captura un turno fijo (todos los planes) ────────────────
create or replace function public.create_fixed_slot(
  p_court_id uuid, p_weekday int, p_starts_at time, p_duration_minutes int,
  p_player_name text, p_player_phone text, p_note text default null, p_starts_on date default null
)
returns table (fixed_slot_id uuid, conflicts date[])
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_court public.courts;
  v_tz text;
  v_id uuid;
  v_next date;
begin
  select * into v_court from public.courts where id = p_court_id and is_active;
  if not found or not private.is_club_member(v_court.club_id) then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;
  if p_weekday not between 0 and 6 then raise exception 'invalid_weekday' using errcode = '22023'; end if;
  select c.timezone into v_tz from public.clubs c where c.id = v_court.club_id;
  -- Horario, duración y tarifa se validan con la próxima fecha de ese día (mismos errores que una reserva).
  v_next := (now() at time zone v_tz)::date + ((p_weekday - extract(dow from (now() at time zone v_tz))::int + 7) % 7);
  if ((v_next + p_starts_at) at time zone v_tz) <= now() then v_next := v_next + 7; end if;
  perform private.slot_price(v_court.venue_id, (v_next + p_starts_at) at time zone v_tz, p_duration_minutes);
  insert into public.fixed_slots (club_id, venue_id, court_id, weekday, starts_at, duration_minutes, player_name, player_phone,
                                  note, status, source, starts_on, decided_at, decided_by)
  values (v_court.club_id, v_court.venue_id, v_court.id, p_weekday, p_starts_at, p_duration_minutes, btrim(p_player_name), p_player_phone,
          nullif(btrim(p_note), ''), 'active', 'reception', coalesce(p_starts_on, (now() at time zone v_tz)::date), now(), auth.uid())
  returning id into v_id;
  return query select v_id, private.sync_fixed_slot(v_id);
end;
$$;

-- ─── API: el jugador pide un turno fijo en línea (Club y Arena) ─────────────
-- Solo desde el servidor de la app (límite de peticiones). No ocupa cancha hasta aprobarse.
create or replace function public.request_fixed_slot(
  p_venue_id uuid, p_weekday int, p_starts_at time, p_duration_minutes int,
  p_player_name text, p_player_phone text, p_note text default null
)
returns table (code text, price_cents bigint)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
  v_tz text;
  v_next date;
  v_price bigint;
  v_code text;
begin
  select * into v_venue from public.venues where id = p_venue_id and is_active;
  if not found then raise exception 'venue_not_found' using errcode = 'P0002'; end if;
  if not private.plan_allows(v_venue.club_id, 'fixed_online') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  if p_weekday not between 0 and 6 then raise exception 'invalid_weekday' using errcode = '22023'; end if;
  select c.timezone into v_tz from public.clubs c where c.id = v_venue.club_id;
  -- Valida horario, duración y tarifa con la próxima fecha de ese día.
  v_next := (now() at time zone v_tz)::date + ((p_weekday - extract(dow from (now() at time zone v_tz))::int + 7) % 7);
  if ((v_next + p_starts_at) at time zone v_tz) <= now() then v_next := v_next + 7; end if;
  v_price := private.slot_price(p_venue_id, (v_next + p_starts_at) at time zone v_tz, p_duration_minutes);
  if (select count(*) from public.fixed_slots f where f.club_id = v_venue.club_id and f.player_phone = p_player_phone and f.status = 'requested') >= 2 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  insert into public.fixed_slots (club_id, venue_id, weekday, starts_at, duration_minutes, player_name, player_phone, note, status, source, starts_on, created_by)
  values (v_venue.club_id, p_venue_id, p_weekday, p_starts_at, p_duration_minutes, btrim(p_player_name), p_player_phone,
          nullif(btrim(p_note), ''), 'requested', 'web', v_next, null)
  returning fixed_slots.code into v_code;
  return query select v_code, v_price;
end;
$$;

-- ─── API: recepción aprueba (eligiendo cancha o la más libre) o rechaza ─────
create or replace function public.decide_fixed_slot(p_id uuid, p_approve boolean, p_court_id uuid default null, p_reason text default null)
returns table (court_label text, conflicts date[])
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s public.fixed_slots;
  v_court uuid := p_court_id;
  v_tz text;
begin
  select * into v_s from public.fixed_slots where id = p_id for update;
  if not found or not private.is_club_member(v_s.club_id) then
    raise exception 'fixed_slot_not_found' using errcode = 'P0002';
  end if;
  if v_s.status <> 'requested' then raise exception 'already_decided' using errcode = 'P0001'; end if;
  if not p_approve then
    update public.fixed_slots set status = 'rejected', decided_reason = nullif(btrim(p_reason), ''), decided_at = now(), decided_by = auth.uid() where id = p_id;
    return query select null::text, '{}'::date[];
    return;
  end if;
  if v_court is null then
    -- La cancha con menos fechas ocupadas en las próximas 8 semanas; empate: orden del club.
    select c.id into v_court from public.courts c
     where c.club_id = v_s.club_id and c.venue_id = v_s.venue_id and c.is_active
     order by private.fixed_slot_busy_dates(v_s, c.id), c.assign_order limit 1;
  elsif not exists (select 1 from public.courts c where c.id = v_court and c.club_id = v_s.club_id and c.is_active) then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;
  select c.timezone into v_tz from public.clubs c where c.id = v_s.club_id;
  update public.fixed_slots
     set status = 'active', court_id = v_court, decided_reason = nullif(btrim(p_reason), ''), decided_at = now(), decided_by = auth.uid(),
         starts_on = greatest(starts_on, (now() at time zone v_tz)::date)
   where id = p_id;
  return query select (select label from public.courts where id = v_court), private.sync_fixed_slot(p_id);
end;
$$;

-- ─── API: pausar, reanudar o terminar un turno ──────────────────────────────
create or replace function public.set_fixed_slot_status(p_id uuid, p_status text)
returns date[]
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s public.fixed_slots;
  v_tz text;
begin
  select * into v_s from public.fixed_slots where id = p_id for update;
  if not found or not private.is_club_member(v_s.club_id) then
    raise exception 'fixed_slot_not_found' using errcode = 'P0002';
  end if;
  if p_status not in ('active', 'paused', 'ended') or v_s.status not in ('active', 'paused') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select c.timezone into v_tz from public.clubs c where c.id = v_s.club_id;
  update public.fixed_slots
     set status = p_status,
         ends_on = case when p_status = 'ended' then (now() at time zone v_tz)::date else ends_on end
   where id = p_id;
  return private.sync_fixed_slot(p_id);
end;
$$;

-- El barrido del panel también extiende el horizonte de los turnos fijos.
create or replace function public.sweep_club(p_club_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_club_member(p_club_id) then
    raise exception 'club_not_found' using errcode = 'P0002';
  end if;
  update public.bookings
     set status = 'released', release_reason = 'expired', updated_at = now()
   where club_id = p_club_id and status = 'hold' and hold_expires_at <= now();
  perform private.expire_overdue(p_club_id);
  for v_id in select k.id from public.classes k where k.club_id = p_club_id and k.is_active and k.court_id is not null loop
    perform private.sync_class_blocks(v_id);
  end loop;
  for v_id in select f.id from public.fixed_slots f where f.club_id = p_club_id and f.status = 'active' loop
    perform private.sync_fixed_slot(v_id);
  end loop;
end;
$$;

revoke execute on function public.create_fixed_slot(uuid, int, time, int, text, text, text, date) from public, anon;
revoke execute on function public.decide_fixed_slot(uuid, boolean, uuid, text) from public, anon;
revoke execute on function public.set_fixed_slot_status(uuid, text) from public, anon;
revoke execute on function public.request_fixed_slot(uuid, int, time, int, text, text, text) from public, anon, authenticated;
grant execute on function public.create_fixed_slot(uuid, int, time, int, text, text, text, date) to authenticated;
grant execute on function public.decide_fixed_slot(uuid, boolean, uuid, text) to authenticated;
grant execute on function public.set_fixed_slot_status(uuid, text) to authenticated;
grant execute on function public.request_fixed_slot(uuid, int, time, int, text, text, text) to service_role;
