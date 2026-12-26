-- Bloque 22 · El club mueve cualquier reserva viva a otra hora o cancha desde el panel.
-- Sin las ventanas ni el límite de cambios del jugador: el personal del club decide.
-- Mismas garantías: horario y tarifa del club, y cero empalmes por la restricción de exclusión.
create or replace function public.staff_move_booking(p_booking_id uuid, p_court_id uuid, p_new_start timestamptz)
returns table (starts_at timestamptz, court_label text, price_cents bigint)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_s public.club_settings;
  v_minutes int;
  v_price bigint;
  v_old text;
  v_old_court text;
begin
  select * into v_b from public.bookings b where b.id = p_booking_id for update;
  if not found or not private.is_club_member(v_b.club_id) then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_b.status not in ('reserved', 'confirmed', 'in_review', 'displaced') then
    raise exception 'not_changeable' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.courts c where c.id = p_court_id and c.venue_id = v_b.venue_id and c.is_active) then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;
  if p_new_start <= now() then raise exception 'start_in_past' using errcode = '22023'; end if;
  if p_new_start = v_b.starts_at and p_court_id = v_b.court_id then raise exception 'same_time' using errcode = '22023'; end if;

  select * into v_s from public.club_settings where club_id = v_b.club_id;
  v_minutes := round(extract(epoch from (v_b.ends_at - v_b.starts_at)) / 60)::int;
  v_price := private.slot_price(v_b.venue_id, p_new_start, v_minutes); -- horario, rejilla y tarifa del club

  perform private.release_expired_holds(v_b.venue_id,
    tstzrange(p_new_start, p_new_start + make_interval(mins => v_minutes + v_s.buffer_minutes), '[)'));

  v_old := to_char(v_b.starts_at at time zone (select timezone from public.clubs where id = v_b.club_id), 'DD/MM HH24:MI');
  select label into v_old_court from public.courts where id = v_b.court_id;
  begin
    update public.bookings
       set starts_at = p_new_start,
           ends_at = p_new_start + make_interval(mins => v_minutes),
           occupied = tstzrange(p_new_start, p_new_start + make_interval(mins => v_minutes + v_s.buffer_minutes), '[)'),
           court_id = p_court_id,
           price_cents = v_price + extras_cents,
           status = case when v_b.status = 'displaced' then 'confirmed' else v_b.status end,
           deposit_due_at = case when deposit_due_at is null then null else least(deposit_due_at, p_new_start) end,
           updated_at = now()
     where id = v_b.id;
  exception when exclusion_violation then
    raise exception 'no_court_available' using errcode = 'P0001';
  end;

  insert into public.booking_events (club_id, booking_id, kind, from_status, to_status, reason, created_by)
  values (v_b.club_id, v_b.id, 'rescheduled', v_b.status,
          case when v_b.status = 'displaced' then 'confirmed'::public.booking_status else v_b.status end,
          'El club la movió desde ' || v_old || ', cancha ' || v_old_court, auth.uid());
  perform private.recompute_booking(v_b.id);

  return query
    select b.starts_at, c.label, b.price_cents from public.bookings b join public.courts c on c.id = b.court_id where b.id = v_b.id;
end;
$$;

revoke execute on function public.staff_move_booking(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.staff_move_booking(uuid, uuid, timestamptz) to authenticated, service_role;
