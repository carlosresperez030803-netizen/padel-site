-- Revisión de seguridad antes de lanzar (2026-12-18).
--
-- 1) Permisos de tabla que sobraban. RLS ya bloqueaba estas escrituras, pero TRUNCATE no pasa por
--    RLS y las tablas nuevas heredaban todos los permisos por defecto. Se dejan solo los que usa la app.
-- 2) Funciones del jugador (inscribirse, apartar con equipo) se llaman solo desde el servidor con la
--    llave secreta, después del límite de peticiones. Una cuenta del panel de otro club no debe
--    poder llamarlas directo.
-- 3) create_hold: una cuenta del panel solo aparta en su propio club, en cualquier canal.
--    Se mira el rol de la sesión (authenticated = panel; service_role = servidor de la app).

-- 1 · Tablas ---------------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('revoke truncate, trigger, references on public.%I from anon, authenticated', t);
    execute format('revoke insert, update, delete on public.%I from anon', t);
  end loop;
end $$;
-- Se escriben solo con funciones SQL (no tienen política de escritura).
revoke insert, update, delete on public.fixed_slots, public.promotions, public.tournament_matches from authenticated;

-- Las tablas que se creen después ya no reciben esos permisos por defecto.
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete on tables from anon;

-- 2 · Funciones del jugador: solo el servidor -------------------------------------------------
revoke execute on function public.enroll_class(uuid, date, text, text) from authenticated;
revoke execute on function public.register_pair(uuid, text, text, text) from authenticated;
revoke execute on function public.hold_equipment(uuid, uuid) from authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'submit_hold_with_equipment' loop
    execute format('revoke execute on function %s from authenticated', f);
  end loop;
end $$;

-- 3 · create_hold: el personal aparta solo en su club --------------------------------------------
do $$
declare
  d text;
  old_check constant text := 'if p_channel = ''reception'' and not private.is_club_member(v_club.id) then';
  new_check constant text := 'if (p_channel = ''reception'' or current_setting(''role'', true) = ''authenticated'') and not private.is_club_member(v_club.id) then';
begin
  d := pg_get_functiondef('public.create_hold(uuid, timestamptz, integer, public.booking_channel, uuid)'::regprocedure);
  if position(old_check in d) = 0 then
    raise exception 'create_hold cambió: revisa esta migración';
  end if;
  execute replace(d, old_check, new_check);
end $$;

-- El servidor (llave secreta) conserva el acceso.
grant execute on function public.enroll_class(uuid, date, text, text) to service_role;
grant execute on function public.register_pair(uuid, text, text, text) to service_role;
grant execute on function public.hold_equipment(uuid, uuid) to service_role;
grant execute on function public.submit_hold_with_equipment(uuid, uuid, text, text, jsonb) to service_role;
