-- Bloque 20 · El propietario elimina un torneo completo (categorías, parejas y cuadro).
-- El cuadro referencia parejas con «restrict», así que se borra en orden dentro de una función.
create function public.delete_tournament(p_tournament_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
begin
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found or not private.is_club_owner(v_t.club_id) then
    raise exception 'tournament_not_found' using errcode = 'P0002';
  end if;
  delete from public.tournament_matches m
   using public.tournament_categories c
   where c.id = m.category_id and c.tournament_id = v_t.id;
  delete from public.tournament_entries e
   using public.tournament_categories c
   where c.id = e.category_id and c.tournament_id = v_t.id;
  delete from public.tournament_categories where tournament_id = v_t.id;
  delete from public.tournaments where id = v_t.id;
end;
$$;
revoke execute on function public.delete_tournament(uuid) from public;
grant execute on function public.delete_tournament(uuid) to authenticated;
