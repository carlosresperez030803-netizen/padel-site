-- «Mis reservas» con cambio de horario (P52, Club y Arena).
--
-- El jugador se identifica con un folio suyo y su celular (o entrando desde el enlace secreto de su
-- folio). La app guarda esa identificación en una cookie firmada del servidor; estas funciones solo
-- las llama el servidor de la app (llave secreta) después del límite de peticiones.
-- Cambio de horario (P28): misma duración, el anticipo pagado se traslada, el precio se recalcula con
-- la tarifa del nuevo horario y se respeta la ventana del club. El folio y los pagos no cambian.

alter table public.booking_events drop constraint booking_events_kind_check;
alter table public.booking_events add constraint booking_events_kind_check
  check (kind in ('blocked', 'unblocked', 'displaced', 'restored', 'cancelled', 'expired', 'contacted', 'rescheduled'));

alter table public.club_settings
  add column reschedule_hours smallint not null default 6 check (reschedule_hours between 0 and 168),
  add column reschedule_max smallint not null default 1 check (reschedule_max between 0 and 5);

-- El propietario también edita la ventana de cambio (permisos por columna, ver 20261215210000).
grant update (reschedule_hours, reschedule_max) on public.club_settings to authenticated;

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
      when 'tournaments'  then c.plan = 'arena'
      else false end
    from public.clubs c where c.id = p_club_id
  ), false);
$$;

-- ─── ¿Este folio es de este celular? ────────────────────────────────────────
create or replace function public.verify_player(p_club_id uuid, p_folio text, p_phone text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.plan_allows(p_club_id, 'my_bookings') and exists (
    select 1 from public.bookings b
     where b.club_id = p_club_id and b.folio = upper(btrim(p_folio)) and b.player_phone = p_phone
       and b.status not in ('hold', 'released', 'blocked'));
$$;

-- Celular dueño de un folio, desde su enlace secreto (para entrar a «Mis reservas» sin escribir nada).
create or replace function public.player_from_token(p_public_token uuid)
returns table (club_id uuid, club_slug text, player_phone text)
language sql stable security definer
set search_path = ''
as $$
  select b.club_id, c.slug, b.player_phone
    from public.bookings b join public.clubs c on c.id = b.club_id
   where b.public_token_hash = extensions.digest(p_public_token::text, 'sha256')
     and b.player_phone is not null and private.plan_allows(b.club_id, 'my_bookings');
$$;

-- ─── Reservas del jugador ───────────────────────────────────────────────────
create or replace function public.player_bookings(p_club_id uuid, p_phone text)
returns table (
  booking_id uuid, folio text, starts_at timestamptz, ends_at timestamptz, court_label text,
  status public.booking_status, payment_status public.payment_status, price_cents bigint, extras_cents bigint,
  paid_cents bigint, deposit_cents bigint, deposit_due_at timestamptz, player_name text,
  can_change boolean, change_note text
)
language sql stable security definer
set search_path = ''
as $$
  with s as (select * from public.club_settings where club_id = p_club_id),
  b as (
    select b.*, (select coalesce(sum(p.amount_cents), 0) from public.payments p where p.booking_id = b.id)::bigint as paid,
           (select count(*) from public.booking_events e where e.booking_id = b.id and e.kind = 'rescheduled') as moves
      from public.bookings b
     where b.club_id = p_club_id and b.player_phone = p_phone
       and b.status in ('reserved', 'confirmed', 'in_review', 'completed', 'no_show', 'cancelled', 'expired')
       and b.starts_at > now() - interval '60 days'
       and private.plan_allows(p_club_id, 'my_bookings')
  )
  select b.id, b.folio, b.starts_at, b.ends_at, c.label, b.status, b.payment_status, b.price_cents, b.extras_cents,
         b.paid, b.deposit_cents, b.deposit_due_at, b.player_name,
         (b.status in ('reserved', 'confirmed') and b.fixed_slot_id is null and b.extras_cents = 0
          and b.starts_at - now() > make_interval(hours => (select reschedule_hours from s))
          and b.moves < (select reschedule_max from s)),
         case
           when b.status not in ('reserved', 'confirmed') then null
           when b.fixed_slot_id is not null then 'Es parte de tu turno fijo: pide el cambio al club.'
           when b.extras_cents > 0 then 'Tiene equipo rentado: pide el cambio al club.'
           when b.moves >= (select reschedule_max from s) then 'Ya usaste tu cambio de horario. Escribe al club.'
           when b.starts_at - now() <= make_interval(hours => (select reschedule_hours from s))
             then 'Los cambios se hacen hasta ' || (select reschedule_hours from s) || ' horas antes. Escribe al club.'
         end
    from b join public.courts c on c.id = b.court_id
   order by b.starts_at desc;
$$;

-- ─── Cambiar horario ────────────────────────────────────────────────────────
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
  v_price := private.slot_price(v_b.venue_id, p_new_start, v_minutes); -- horario, rejilla y tarifa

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
             price_cents = v_price + extras_cents,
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

revoke execute on function public.verify_player(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.player_from_token(uuid) from public, anon, authenticated;
revoke execute on function public.player_bookings(uuid, text) from public, anon, authenticated;
revoke execute on function public.player_reschedule(uuid, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.verify_player(uuid, text, text) to service_role;
grant execute on function public.player_from_token(uuid) to service_role;
grant execute on function public.player_bookings(uuid, text) to service_role;
grant execute on function public.player_reschedule(uuid, text, uuid, timestamptz) to service_role;
