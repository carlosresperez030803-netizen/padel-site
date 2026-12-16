-- Promociones (anexo B: Club y Arena).
--
-- Dos tipos:
--  · horario: descuento automático en ciertos días y horas (p. ej. mañanas entre semana −20 %).
--    Se aplica dentro de private.slot_price, así que el precio ya sale rebajado en la página, el
--    apartado, los turnos fijos y los cambios de horario. Si varias aplican, gana la mayor.
--  · código: el jugador lo escribe al reservar. Rebaja la renta (no el equipo) antes de calcular el
--    anticipo. Puede tener tope de usos y limitarse a una vez por celular; ambas reglas se revisan
--    en la base al confirmar el apartado, no solo en la pantalla.

create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 60),
  kind text not null check (kind in ('schedule', 'code')),
  code text check (code is null or code ~ '^[A-Z0-9]{3,20}$'),
  percent_off smallint check (percent_off between 1 and 90),
  amount_off_cents bigint check (amount_off_cents > 0 and amount_off_cents <= 10000000),
  weekdays smallint[] check (weekdays is null or (weekdays <@ array[0,1,2,3,4,5,6]::smallint[] and cardinality(weekdays) between 1 and 7)),
  starts_time time,
  ends_time time,
  valid_from date,
  valid_until date,
  max_uses int check (max_uses is null or max_uses between 1 and 100000),
  once_per_phone boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  check ((percent_off is null) <> (amount_off_cents is null)),
  check (kind <> 'code' or code is not null),
  check (kind <> 'schedule' or (code is null and weekdays is not null and starts_time is not null and ends_time is not null and starts_time < ends_time)),
  check (valid_until is null or valid_from is null or valid_until >= valid_from)
);
create unique index promotions_code_uq on public.promotions (club_id, code) where code is not null;
create index promotions_club_idx on public.promotions (club_id, kind) where is_active;

alter table public.promotions enable row level security;
-- El personal del club las ve; se crean y cambian solo con las funciones de abajo (propietario).
create policy promotions_member_read on public.promotions for select to authenticated
  using (private.is_club_member(club_id));

alter table public.bookings
  add column promo_id uuid references public.promotions (id) on delete restrict,
  add column discount_cents bigint not null default 0 check (discount_cents >= 0);
create index bookings_promo_idx on public.bookings (promo_id) where promo_id is not null;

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
      when 'my_bookings'  then c.plan in ('club', 'arena')
      when 'promotions'   then c.plan in ('club', 'arena')
      when 'tournaments'  then c.plan = 'arena'
      else false end
    from public.clubs c where c.id = p_club_id
  ), false);
$$;

-- Descuento de una promoción sobre un importe, redondeado a pesos completos.
create or replace function private.promo_discount(p public.promotions, p_base bigint)
returns bigint
language sql immutable
set search_path = ''
as $$
  select case
    when p.percent_off is not null then least(p_base, (round(p_base * p.percent_off / 100.0 / 100.0) * 100)::bigint)
    else least(p_base, p.amount_off_cents)
  end;
$$;

-- ─── Precio de un horario, ahora con promociones de horario ─────────────────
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
  v_off bigint;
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

  -- Promoción de horario: cuenta la hora de inicio, como las tarifas.
  if private.plan_allows(v_club_id, 'promotions') then
    select max(private.promo_discount(p, v_price)) into v_off
      from public.promotions p
     where p.club_id = v_club_id and p.kind = 'schedule' and p.is_active
       and extract(dow from v_local_start)::smallint = any (p.weekdays)
       and v_local_start::time >= p.starts_time and v_local_start::time < p.ends_time
       and (p.valid_from is null or v_local_start::date >= p.valid_from)
       and (p.valid_until is null or v_local_start::date <= p.valid_until);
    v_price := v_price - coalesce(v_off, 0);
  end if;

  return v_price;
end;
$$;
revoke execute on function private.slot_price(uuid, timestamptz, int) from public;

-- ─── Promociones de horario visibles en la página del club ──────────────────
create or replace function public.public_promotions(p_club_id uuid)
returns table (name text, percent_off smallint, amount_off_cents bigint, weekdays smallint[], starts_time time, ends_time time, valid_until date)
language sql stable security definer
set search_path = ''
as $$
  select p.name, p.percent_off, p.amount_off_cents, p.weekdays, p.starts_time, p.ends_time, p.valid_until
    from public.promotions p join public.clubs c on c.id = p.club_id
   where p.club_id = p_club_id and p.kind = 'schedule' and p.is_active
     and private.plan_allows(p_club_id, 'promotions')
     and (p.valid_until is null or p.valid_until >= (now() at time zone c.timezone)::date)
   order by p.created_at;
$$;
grant execute on function public.public_promotions(uuid) to anon, authenticated;

-- ─── Validación de un código contra una reserva ─────────────────────────────
-- Devuelve el error como texto (null si es válido) para usarlo al aplicar y al confirmar.
create or replace function private.promo_code_problem(p public.promotions, p_booking public.bookings, p_phone text)
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  v_day date;
begin
  if not p.is_active or p.kind <> 'code' then return 'promo_not_found'; end if;
  select (p_booking.starts_at at time zone c.timezone)::date into v_day from public.clubs c where c.id = p.club_id;
  if (p.valid_from is not null and v_day < p.valid_from) or (p.valid_until is not null and v_day > p.valid_until) then
    return 'promo_not_valid_for_date';
  end if;
  if p.max_uses is not null and (
    select count(*) from public.bookings b
     where b.promo_id = p.id and b.id <> p_booking.id
       and b.status in ('reserved', 'confirmed', 'in_review', 'completed', 'no_show')) >= p.max_uses then
    return 'promo_sold_out';
  end if;
  if p.once_per_phone and p_phone is not null and exists (
    select 1 from public.bookings b
     where b.promo_id = p.id and b.id <> p_booking.id and b.player_phone = p_phone
       and b.status in ('reserved', 'confirmed', 'in_review', 'completed', 'no_show')) then
    return 'promo_already_used';
  end if;
  return null;
end;
$$;

-- ─── Aplicar o quitar un código en un apartado (servidor) ───────────────────
create or replace function public.apply_promo_code(p_hold_id uuid, p_hold_token uuid, p_code text)
returns table (name text, discount_cents bigint, price_cents bigint, deposit_cents bigint)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_p public.promotions;
  v_base bigint;
  v_off bigint := 0;
  v_problem text;
begin
  select * into v_b from public.bookings b
   where b.id = p_hold_id and b.hold_token_hash = extensions.digest(p_hold_token::text, 'sha256')
   for update;
  if not found or v_b.status <> 'hold' or v_b.hold_expires_at <= now() then
    raise exception 'hold_not_available' using errcode = 'P0001';
  end if;
  if not private.plan_allows(v_b.club_id, 'promotions') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;

  v_base := v_b.price_cents + v_b.discount_cents; -- renta sin el código anterior
  if p_code is not null and btrim(p_code) <> '' then
    select * into v_p from public.promotions p
     where p.club_id = v_b.club_id and p.code = upper(btrim(p_code)) and p.kind = 'code';
    if not found then raise exception 'promo_not_found' using errcode = 'P0002'; end if;
    v_problem := private.promo_code_problem(v_p, v_b, null);
    if v_problem is not null then raise exception '%', v_problem using errcode = 'P0001'; end if;
    v_off := private.promo_discount(v_p, v_base);
  end if;

  update public.bookings b
     set price_cents = v_base - v_off, discount_cents = v_off,
         promo_id = v_p.id, updated_at = now()
   where b.id = v_b.id;

  return query select v_p.name, v_off, v_base - v_off, private.deposit_for(v_b.club_id, v_base - v_off);
end;
$$;
revoke execute on function public.apply_promo_code(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.apply_promo_code(uuid, uuid, text) to service_role;

-- Al confirmar un apartado con código se vuelven a revisar tope y una-vez-por-celular,
-- con candado por promoción para que dos jugadores no tomen el último lugar a la vez.
create or replace function private.check_promo_on_submit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_p public.promotions;
  v_problem text;
begin
  perform pg_advisory_xact_lock(hashtextextended('promo:' || new.promo_id::text, 0));
  select * into v_p from public.promotions where id = new.promo_id;
  v_problem := private.promo_code_problem(v_p, new, new.player_phone);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger bookings_promo_on_submit
  before update of status on public.bookings
  for each row
  when (old.status = 'hold' and new.status in ('reserved', 'confirmed') and new.promo_id is not null)
  execute function private.check_promo_on_submit();

-- ─── Alta y cambios (propietario) ───────────────────────────────────────────
create or replace function public.save_promotion(
  p_club_id uuid, p_id uuid, p_name text, p_kind text, p_code text, p_percent_off int, p_amount_off_cents bigint,
  p_weekdays smallint[], p_starts_time time, p_ends_time time, p_valid_from date, p_valid_until date,
  p_max_uses int, p_once_per_phone boolean
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_club uuid := p_club_id;
  v_id uuid;
begin
  if p_id is not null and not exists (select 1 from public.promotions p where p.id = p_id and p.club_id = p_club_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_club is null or not private.is_club_owner(v_club) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not private.plan_allows(v_club, 'promotions') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.promotions (club_id, name, kind, code, percent_off, amount_off_cents, weekdays, starts_time, ends_time,
                                   valid_from, valid_until, max_uses, once_per_phone, created_by)
    values (v_club, btrim(p_name), p_kind, case when p_kind = 'code' then upper(btrim(p_code)) end, p_percent_off, p_amount_off_cents,
            case when p_kind = 'schedule' then p_weekdays end, case when p_kind = 'schedule' then p_starts_time end,
            case when p_kind = 'schedule' then p_ends_time end, p_valid_from, p_valid_until,
            case when p_kind = 'code' then p_max_uses end, p_kind = 'code' and coalesce(p_once_per_phone, false), auth.uid())
    returning id into v_id;
  else
    update public.promotions set
      name = btrim(p_name), percent_off = p_percent_off, amount_off_cents = p_amount_off_cents,
      weekdays = case when kind = 'schedule' then p_weekdays end,
      starts_time = case when kind = 'schedule' then p_starts_time end,
      ends_time = case when kind = 'schedule' then p_ends_time end,
      valid_from = p_valid_from, valid_until = p_valid_until,
      max_uses = case when kind = 'code' then p_max_uses end,
      once_per_phone = kind = 'code' and coalesce(p_once_per_phone, false)
    where id = p_id returning id into v_id;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'code_taken' using errcode = '23505';
end;
$$;

create or replace function public.set_promotion_active(p_id uuid, p_active boolean)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_club uuid;
begin
  select club_id into v_club from public.promotions where id = p_id;
  if v_club is null or not private.is_club_owner(v_club) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.promotions set is_active = p_active where id = p_id;
end;
$$;

revoke execute on function public.save_promotion(uuid, uuid, text, text, text, int, bigint, smallint[], time, time, date, date, int, boolean) from public, anon;
revoke execute on function public.set_promotion_active(uuid, boolean) from public, anon;
grant execute on function public.save_promotion(uuid, uuid, text, text, text, int, bigint, smallint[], time, time, date, date, int, boolean) to authenticated;
grant execute on function public.set_promotion_active(uuid, boolean) to authenticated;

-- ─── El cambio de horario del jugador conserva su código de promoción ───────
create or replace function public.player_reschedule(p_club_id uuid, p_phone text, p_booking_id uuid, p_new_start timestamptz)
returns table (folio text, starts_at timestamptz, court_label text, price_cents bigint, paid_cents bigint)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_s public.club_settings;
  v_minutes int;
  v_price bigint;
  v_court record;
  v_moved boolean := false;
  v_old text;
  v_off bigint := 0;
begin
  if not private.plan_allows(p_club_id, 'my_bookings') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  select * into v_b from public.bookings b where b.id = p_booking_id and b.club_id = p_club_id and b.player_phone = p_phone for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0002'; end if;
  select * into v_s from public.club_settings where club_id = p_club_id;

  if v_b.status not in ('reserved', 'confirmed') then raise exception 'not_changeable' using errcode = 'P0001'; end if;
  if v_b.fixed_slot_id is not null or v_b.extras_cents > 0 then raise exception 'ask_the_club' using errcode = 'P0001'; end if;
  if v_b.starts_at - now() <= make_interval(hours => v_s.reschedule_hours) then raise exception 'change_window_closed' using errcode = 'P0001'; end if;
  if (select count(*) from public.booking_events e where e.booking_id = v_b.id and e.kind = 'rescheduled') >= v_s.reschedule_max then
    raise exception 'change_limit_reached' using errcode = 'P0001';
  end if;
  if p_new_start <= now() then raise exception 'start_in_past' using errcode = '22023'; end if;
  if p_new_start = v_b.starts_at then raise exception 'same_time' using errcode = '22023'; end if;

  v_minutes := round(extract(epoch from (v_b.ends_at - v_b.starts_at)) / 60)::int;
  v_price := private.slot_price(v_b.venue_id, p_new_start, v_minutes); -- horario, rejilla, tarifa y promo de horario
  -- Un código de promoción ya usado se conserva sobre el nuevo precio.
  if v_b.promo_id is not null then
    select private.promo_discount(p, v_price) into v_off from public.promotions p where p.id = v_b.promo_id;
  end if;

  -- Libera holds vencidos y apartados sin anticipo antes de buscar lugar (igual que al apartar).
  perform private.release_expired_holds(v_b.venue_id,
    tstzrange(p_new_start, p_new_start + make_interval(mins => v_minutes + v_s.buffer_minutes), '[)'));

  -- Primero la misma cancha; si no, la primera libre según el orden del club.
  for v_court in
    select c.id, c.label from public.courts c
     where c.venue_id = v_b.venue_id and c.is_active
     order by (c.id = v_b.court_id) desc, c.assign_order
  loop
    begin
      v_old := to_char(v_b.starts_at at time zone (select timezone from public.clubs where id = p_club_id), 'DD/MM HH24:MI');
      update public.bookings
         set starts_at = p_new_start,
             ends_at = p_new_start + make_interval(mins => v_minutes),
             occupied = tstzrange(p_new_start, p_new_start + make_interval(mins => v_minutes + v_s.buffer_minutes), '[)'),
             court_id = v_court.id,
             price_cents = v_price - v_off + extras_cents,
             discount_cents = v_off,
             deposit_due_at = case when deposit_due_at is null then null else least(deposit_due_at, p_new_start) end,
             updated_at = now()
       where id = v_b.id;
      v_moved := true;
      exit;
    exception when exclusion_violation then
      null; -- Esa cancha está ocupada; se prueba la siguiente.
    end;
  end loop;
  if not v_moved then raise exception 'no_court_available' using errcode = 'P0001'; end if;

  insert into public.booking_events (club_id, booking_id, kind, from_status, to_status, reason, created_by)
  values (v_b.club_id, v_b.id, 'rescheduled', v_b.status, v_b.status, 'El jugador cambió de ' || v_old, null);
  perform private.recompute_booking(v_b.id);

  return query
    select b.folio, b.starts_at, c.label, b.price_cents, (select coalesce(sum(p.amount_cents), 0) from public.payments p where p.booking_id = b.id)::bigint
      from public.bookings b join public.courts c on c.id = b.court_id where b.id = v_b.id;
end;
$$;


-- ¿Mostrar el campo «Código de promoción»? Solo si el club tiene alguno vigente (sin revelar cuáles).
create or replace function public.club_has_promo_codes(p_club_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.plan_allows(p_club_id, 'promotions') and exists (
    select 1 from public.promotions p join public.clubs c on c.id = p.club_id
     where p.club_id = p_club_id and p.kind = 'code' and p.is_active
       and (p.valid_until is null or p.valid_until >= (now() at time zone c.timezone)::date));
$$;
grant execute on function public.club_has_promo_codes(uuid) to anon, authenticated;
