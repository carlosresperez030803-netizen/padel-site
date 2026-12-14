-- Bloque 6 · Bloqueos de cancha y cierre por lluvia (P14, P60), reapertura manual (P78),
-- cancelaciones con historial (P77), vencimiento del apartado sin anticipo y avisos manuales (P81).

-- ─── Columnas e historial ────────────────────────────────────────────────────
alter table public.bookings add column status_reason text check (status_reason is null or length(btrim(status_reason)) between 3 and 300);

-- Historial de cambios de estado hechos por personas o por el vencimiento. No se edita ni se borra.
create table public.booking_events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id),
  booking_id uuid not null references public.bookings (id),
  kind text not null check (kind in ('blocked', 'unblocked', 'displaced', 'restored', 'cancelled', 'expired', 'contacted')),
  from_status public.booking_status,
  to_status public.booking_status,
  reason text check (reason is null or length(btrim(reason)) between 3 and 300),
  created_by uuid references auth.users (id),  -- null = el sistema (vencimiento)
  created_at timestamptz not null default now()
);
create index booking_events_booking_idx on public.booking_events (booking_id, created_at);
create index booking_events_club_idx on public.booking_events (club_id, created_at);

alter table public.booking_events enable row level security;
create policy booking_events_member_read on public.booking_events for select to authenticated
  using ((select private.is_club_member(club_id)));
revoke insert, update, delete, truncate on public.booking_events from anon, authenticated;

create or replace function private.booking_events_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'booking_events_immutable' using errcode = '42501';
end;
$$;
create trigger booking_events_no_update before update or delete on public.booking_events
  for each row execute function private.booking_events_immutable();

-- ─── Cero empalmes con bloqueos ──────────────────────────────────────────────
-- Dos restricciones de exclusión parciales:
--   A (ya existe): reservas entre sí, incluida «Desplazada», que sigue ocupando hasta resolverse.
--   B (nueva): un bloqueo choca con cualquier ocupación activa salvo «Desplazada», que es justo
--      la reserva que el cierre por lluvia dejó debajo. Para devolverla a «Confirmada» hay que
--      reabrir primero (P78): la restricción B lo impide mientras el bloqueo siga.
alter table public.bookings add constraint bookings_no_overlap_blocks exclude using gist (
  court_id with =,
  occupied with &&
) where (status in ('hold', 'reserved', 'confirmed', 'in_review', 'blocked'));

-- Un bloqueo no es una reserva: no lleva folio ni jugador.
alter table public.bookings drop constraint bookings_folio_when_booked;
alter table public.bookings add constraint bookings_folio_when_booked check (
  status in ('hold', 'released', 'blocked') or (folio is not null and public_token_hash is not null)
);

alter table public.bookings add constraint bookings_block_shape check (
  status <> 'blocked' or (price_cents = 0 and status_reason is not null)
);

create or replace function private.booking_occupies(p_status public.booking_status, p_hold_expires_at timestamptz)
returns boolean
language sql stable
set search_path = ''
as $$
  select p_status in ('reserved', 'confirmed', 'displaced', 'in_review', 'blocked')
      or (p_status = 'hold' and p_hold_expires_at > now());
$$;

create or replace function private.log_event(
  p_booking public.bookings, p_kind text, p_to public.booking_status, p_reason text
) returns void
language sql
set search_path = ''
as $$
  insert into public.booking_events (club_id, booking_id, kind, from_status, to_status, reason, created_by)
  values (p_booking.club_id, p_booking.id, p_kind, p_booking.status, p_to, nullif(btrim(p_reason), ''), auth.uid());
$$;

-- ─── Vencimiento del apartado sin anticipo ───────────────────────────────────
-- Se aplica al consultar disponibilidad o agenda (no hay tareas programadas en el piloto).
create or replace function private.expire_overdue(p_club_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  for v_b in
    select * from public.bookings
    where club_id = p_club_id and status = 'reserved' and deposit_due_at <= now()
    for update skip locked
  loop
    -- Lo hace el sistema, aunque lo dispare la consulta de una persona: created_by queda vacío.
    insert into public.booking_events (club_id, booking_id, kind, from_status, to_status, reason, created_by)
    values (v_b.club_id, v_b.id, 'expired', v_b.status, 'expired', 'No llegó el anticipo a tiempo', null);
    update public.bookings set status = 'expired', updated_at = now() where id = v_b.id;
    perform private.recompute_booking(v_b.id);
  end loop;
end;
$$;

-- Las retenciones vencidas y los apartados sin anticipo se liberan antes de buscar lugar.
create or replace function private.release_expired_holds(p_venue_id uuid, p_range tstzrange)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.bookings
     set status = 'released', release_reason = 'expired', updated_at = now()
   where venue_id = p_venue_id
     and status = 'hold'
     and hold_expires_at <= now()
     and occupied && p_range;
  perform private.expire_overdue((select club_id from public.venues where id = p_venue_id));
end;
$$;

-- El panel lo llama al abrir la agenda: deja al día los vencimientos del club.
create or replace function public.sweep_club(p_club_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not private.is_club_member(p_club_id) then
    raise exception 'club_not_found' using errcode = 'P0002';
  end if;
  update public.bookings
     set status = 'released', release_reason = 'expired', updated_at = now()
   where club_id = p_club_id and status = 'hold' and hold_expires_at <= now();
  perform private.expire_overdue(p_club_id);
end;
$$;

-- ─── API: bloquear una cancha (P14) o cerrarla por lluvia (P60) ──────────────
-- Sin p_displace: si hay reservas en ese intervalo, no bloquea y avisa.
-- Con p_displace: las reservas pasan a «Desplazada» con su folio y pagos; no se cancela,
-- reembolsa ni envía nada (P60, D-14 B). Las retenciones en curso se liberan.
create or replace function public.block_court(
  p_court_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_reason text, p_displace boolean default false
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_court public.courts;
  v_range tstzrange;
  v_b public.bookings;
  v_id uuid;
begin
  select * into v_court from public.courts where id = p_court_id;
  if not found or not private.is_club_member(v_court.club_id) then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_ends_at <= p_starts_at or p_ends_at - p_starts_at > interval '31 days' or p_ends_at <= now() then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  v_range := tstzrange(p_starts_at, p_ends_at, '[)');

  update public.bookings
     set status = 'released', release_reason = 'expired', updated_at = now()
   where court_id = p_court_id and status = 'hold' and hold_expires_at <= now() and occupied && v_range;

  for v_b in
    select * from public.bookings
    where court_id = p_court_id and occupied && v_range
      and status in ('hold', 'reserved', 'confirmed', 'in_review')
    order by starts_at
    for update
  loop
    if not p_displace then
      raise exception 'court_has_bookings' using errcode = 'P0001';
    end if;
    if v_b.status = 'hold' then
      update public.bookings set status = 'released', release_reason = 'blocked', updated_at = now() where id = v_b.id;
    else
      perform private.log_event(v_b, 'displaced', 'displaced', p_reason);
      update public.bookings set status = 'displaced', status_reason = btrim(p_reason), updated_at = now() where id = v_b.id;
    end if;
  end loop;

  insert into public.bookings (
    club_id, venue_id, court_id, channel, status, payment_status, starts_at, ends_at, occupied,
    price_cents, status_reason, created_by
  ) values (
    v_court.club_id, v_court.venue_id, v_court.id, 'reception', 'blocked', 'not_required', p_starts_at, p_ends_at, v_range,
    0, btrim(p_reason), auth.uid()
  ) returning id into v_id;
  perform private.log_event((select b from public.bookings b where b.id = v_id), 'blocked', 'blocked', p_reason);
  return v_id;
exception when exclusion_violation then
  raise exception 'court_has_bookings' using errcode = 'P0001';
end;
$$;

-- ─── API: reabrir (P78). Manual; las desplazadas no regresan solas. ─────────
create or replace function public.unblock_court(p_block_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_block_id and status = 'blocked' for update;
  if not found or not private.is_club_member(v_b.club_id) then
    raise exception 'block_not_found' using errcode = 'P0002';
  end if;
  perform private.log_event(v_b, 'unblocked', 'released', null);
  update public.bookings set status = 'released', release_reason = 'unblocked', updated_at = now() where id = v_b.id;
end;
$$;

-- Recepción confirma cada desplazada al reabrir: vuelve a su estado anterior.
create or replace function public.restore_booking(p_booking_id uuid)
returns public.booking_status
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_prev public.booking_status;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or not private.is_club_member(v_b.club_id) then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_b.status <> 'displaced' then
    raise exception 'not_displaced' using errcode = 'P0001';
  end if;
  select from_status into v_prev from public.booking_events
  where booking_id = v_b.id and kind = 'displaced' order by created_at desc limit 1;
  v_prev := coalesce(v_prev, 'confirmed');

  perform private.log_event(v_b, 'restored', v_prev, null);
  update public.bookings set status = v_prev, status_reason = null, updated_at = now() where id = v_b.id;
  perform private.recompute_booking(v_b.id);
  return (select status from public.bookings where id = v_b.id);
exception when exclusion_violation then
  raise exception 'court_still_blocked' using errcode = 'P0001';
end;
$$;

-- ─── API: cancelar con motivo (P77) ──────────────────────────────────────────
-- Libera la cancha. Si hubo dinero, el pago queda «Por revisar» (la política de devolución es V02).
create or replace function public.cancel_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or not private.is_club_member(v_b.club_id) then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_b.status not in ('reserved', 'confirmed', 'in_review', 'displaced') then
    raise exception 'not_cancellable' using errcode = 'P0001';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  perform private.log_event(v_b, 'cancelled', 'cancelled', p_reason);
  update public.bookings set status = 'cancelled', status_reason = btrim(p_reason), updated_at = now() where id = v_b.id;
  perform private.recompute_booking(v_b.id);
end;
$$;

-- ─── API: «Contacto realizado» tras enviar el borrador de WhatsApp (P69, P81) ─
create or replace function public.mark_contacted(p_booking_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking_id;
  if not found or not private.is_club_member(v_b.club_id) then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  perform private.log_event(v_b, 'contacted', v_b.status, null);
end;
$$;

-- ─── Disponibilidad con el anticipo calculado en la base (una sola fuente) ──
drop function public.available_slots(uuid, date, int);
create function public.available_slots(p_venue_id uuid, p_date date, p_duration_minutes int)
returns table (starts_at timestamptz, free_courts int, price_cents bigint, deposit_cents bigint)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_club_id uuid;
  v_tz text;
  v_settings public.club_settings;
begin
  select c.id, c.timezone into v_club_id, v_tz
  from public.venues v join public.clubs c on c.id = v.club_id
  where v.id = p_venue_id and v.is_active and c.is_active;
  if not found then
    raise exception 'venue_not_found' using errcode = 'P0002';
  end if;
  select s.* into v_settings from public.club_settings s where s.club_id = v_club_id;

  if not (p_duration_minutes = any (v_settings.allowed_durations_minutes)) then
    raise exception 'duration_not_allowed' using errcode = '22023';
  end if;
  perform private.expire_overdue(v_club_id);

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
  ),
  priced as (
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
               )) as free,
           (select r.price_cents from public.rates r
             where r.venue_id = p_venue_id
               and r.duration_minutes = p_duration_minutes
               and extract(dow from (s.s_start at time zone v_tz))::smallint = any (r.weekdays)
               and (s.s_start at time zone v_tz)::time >= r.starts_at
               and (s.s_start at time zone v_tz)::time < r.ends_at
             order by r.price_cents desc limit 1) as price
    from slots s
    where s.s_start > now()
  )
  select p.s_start, p.free, p.price,
         case when p.price is null then null else private.deposit_for(v_club_id, p.price) end
  from priced p
  order by p.s_start;
end;
$$;

revoke execute on function private.log_event(public.bookings, text, public.booking_status, text),
  private.expire_overdue(uuid), private.booking_events_immutable() from public;
revoke execute on function public.available_slots(uuid, date, int) from public;
grant execute on function public.available_slots(uuid, date, int) to anon, authenticated;
revoke execute on function public.sweep_club(uuid), public.block_court(uuid, timestamptz, timestamptz, text, boolean),
  public.unblock_court(uuid), public.restore_booking(uuid), public.cancel_booking(uuid, text),
  public.mark_contacted(uuid) from public, anon;
grant execute on function public.sweep_club(uuid), public.block_court(uuid, timestamptz, timestamptz, text, boolean),
  public.unblock_court(uuid), public.restore_booking(uuid), public.cancel_booking(uuid, text),
  public.mark_contacted(uuid) to authenticated;
