-- Terminar un turno que todavía no empieza (aprobado hoy para el próximo jueves) chocaba con
-- «ends_on >= starts_on». Al terminarlo, ambas fechas quedan en hoy: ya no genera nada.
create or replace function public.set_fixed_slot_status(p_id uuid, p_status text)
returns date[]
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_s public.fixed_slots;
  v_today date;
begin
  select * into v_s from public.fixed_slots where id = p_id for update;
  if not found or not private.is_club_member(v_s.club_id) then
    raise exception 'fixed_slot_not_found' using errcode = 'P0002';
  end if;
  if p_status not in ('active', 'paused', 'ended') or v_s.status not in ('active', 'paused') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select (now() at time zone c.timezone)::date into v_today from public.clubs c where c.id = v_s.club_id;
  update public.fixed_slots
     set status = p_status,
         starts_on = case when p_status = 'ended' then least(starts_on, v_today) else starts_on end,
         ends_on = case when p_status = 'ended' then v_today else ends_on end
   where id = p_id;
  return private.sync_fixed_slot(p_id);
end;
$$;
revoke execute on function public.set_fixed_slot_status(uuid, text) from public, anon;
grant execute on function public.set_fixed_slot_status(uuid, text) to authenticated;
