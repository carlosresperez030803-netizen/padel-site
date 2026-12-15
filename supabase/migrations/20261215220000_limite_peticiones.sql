-- Auditoría previa al lanzamiento · límite de peticiones y protección contra bots.
--
-- Las funciones que apartan, inscriben o registran ya no se pueden llamar directo desde internet
-- con la llave pública: solo desde el servidor de la app, que antes cuenta las peticiones de cada
-- visitante (por su IP, guardada como hash) y frena a quien abuse. Así un bot no puede retener
-- todas las canchas ni llenar las clases.
-- Recepción (sesión de personal) sigue usando create_hold desde el panel.

create table private.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
alter table private.rate_limits enable row level security; -- sin políticas: solo funciones definer

create or replace function public.take_rate(p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  if p_key is null or length(p_key) > 200 or p_max < 1 or p_window_seconds < 1 then
    raise exception 'invalid_rate' using errcode = '22023';
  end if;
  insert into private.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
        window_start = case when r.window_start <= now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  -- Limpieza ligera de ventanas viejas.
  if random() < 0.02 then
    delete from private.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_max;
end;
$$;
revoke execute on function public.take_rate(text, integer, integer) from public, anon, authenticated;
grant execute on function public.take_rate(text, integer, integer) to service_role;

revoke execute on function public.create_hold(uuid, timestamptz, integer, public.booking_channel, uuid) from anon;
revoke execute on function public.retry_hold(uuid, uuid) from anon;
revoke execute on function public.release_hold(uuid, uuid) from anon;
revoke execute on function public.submit_hold(uuid, uuid, text, text) from anon;
revoke execute on function public.submit_hold_with_equipment(uuid, uuid, text, text, jsonb) from anon;
revoke execute on function public.hold_equipment(uuid, uuid) from anon;
revoke execute on function public.enroll_class(uuid, date, text, text) from anon;
revoke execute on function public.register_pair(uuid, text, text, text) from anon;

grant execute on function public.create_hold(uuid, timestamptz, integer, public.booking_channel, uuid) to service_role;
grant execute on function public.retry_hold(uuid, uuid) to service_role;
grant execute on function public.release_hold(uuid, uuid) to service_role;
grant execute on function public.submit_hold(uuid, uuid, text, text) to service_role;
grant execute on function public.submit_hold_with_equipment(uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.hold_equipment(uuid, uuid) to service_role;
grant execute on function public.enroll_class(uuid, date, text, text) to service_role;
grant execute on function public.register_pair(uuid, text, text, text) to service_role;
