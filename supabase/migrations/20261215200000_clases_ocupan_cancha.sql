-- Bloque 7b · Una clase con cancha fija ocupa esa cancha en la agenda.
-- Cada sesión de las próximas 8 semanas se guarda como un bloqueo ligado a la clase, así la
-- disponibilidad, la retención y la restricción de cero empalmes la respetan sin cambiar nada más.
-- Si en esa hora ya hay una reserva, la sesión no la desplaza: se omite y recepción lo ve en la agenda.

alter table public.bookings add column class_id uuid references public.classes (id) on delete set null;
create index bookings_class_idx on public.bookings (class_id) where class_id is not null;

create or replace function private.sync_class_blocks(p_class_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_k public.classes;
  v_tz text;
  v_d date;
  v_start timestamptz;
  v_end timestamptz;
begin
  select * into v_k from public.classes where id = p_class_id;
  -- Quita las sesiones futuras que ya no correspondan (cambió hora, cancha o se pausó).
  -- Las que tienen historial se liberan en vez de borrarse (el historial es inmutable).
  update public.bookings b set status = 'released', release_reason = 'class_changed', updated_at = now()
   where b.class_id = p_class_id and b.status = 'blocked' and b.starts_at > now()
     and (v_k.id is null or not v_k.is_active or v_k.court_id is null or b.court_id <> v_k.court_id
          or extract(dow from b.starts_at at time zone (select c.timezone from public.clubs c where c.id = b.club_id))::int <> v_k.weekday
          or (b.starts_at at time zone (select c.timezone from public.clubs c where c.id = b.club_id))::time <> v_k.starts_at
          or b.ends_at - b.starts_at <> make_interval(mins => v_k.duration_minutes));
  if v_k.id is null or not v_k.is_active or v_k.court_id is null
     or not private.plan_allows(v_k.club_id, 'classes') then
    return;
  end if;
  select c.timezone into v_tz from public.clubs c where c.id = v_k.club_id;

  for v_d in
    select d::date from generate_series((now() at time zone v_tz)::date, (now() at time zone v_tz)::date + 55, interval '1 day') d
    where extract(dow from d)::int = v_k.weekday
  loop
    v_start := (v_d + v_k.starts_at) at time zone v_tz;
    v_end := v_start + make_interval(mins => v_k.duration_minutes);
    continue when v_start <= now();
      -- Una sesión que recepción ya liberó a mano no se vuelve a bloquear.
    continue when exists (select 1 from public.bookings b where b.class_id = v_k.id and b.starts_at = v_start
                            and (b.status = 'blocked' or b.release_reason is distinct from 'class_changed'));
    begin
      insert into public.bookings (club_id, venue_id, court_id, channel, status, payment_status, starts_at, ends_at, occupied,
                                   price_cents, status_reason, class_id)
      values (v_k.club_id, v_k.venue_id, v_k.court_id, 'reception', 'blocked', 'not_required', v_start, v_end,
              tstzrange(v_start, v_end, '[)'), 0, 'Clase: ' || v_k.title || ' con ' || v_k.coach, v_k.id);
    exception when exclusion_violation then
      null; -- Ya hay una reserva en esa hora: la sesión se omite.
    end;
  end loop;
end;
$$;
revoke execute on function private.sync_class_blocks(uuid) from public;

create or replace function private.classes_sync_trigger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.sync_class_blocks(coalesce(new.id, old.id));
  return null;
end;
$$;
revoke execute on function private.classes_sync_trigger() from public;

create trigger classes_sync_blocks
  after insert or update of court_id, weekday, starts_at, duration_minutes, is_active on public.classes
  for each row execute function private.classes_sync_trigger();

-- Al borrar una clase, sus sesiones futuras dejan de ocupar la cancha.
create or replace function private.classes_delete_trigger()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.bookings set status = 'released', release_reason = 'class_changed', updated_at = now()
   where class_id = old.id and status = 'blocked' and starts_at > now();
  return old;
end;
$$;
revoke execute on function private.classes_delete_trigger() from public;
create trigger classes_delete_blocks before delete on public.classes
  for each row execute function private.classes_delete_trigger();

-- El barrido del panel también extiende el horizonte de 8 semanas.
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
end;
$$;

-- Clases que ya existían.
select private.sync_class_blocks(k.id) from public.classes k;
