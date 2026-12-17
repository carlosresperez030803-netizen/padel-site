-- Altas y bajas de parejas del torneo desde el panel (recepción y dueño).
-- La inscripción pública sigue en register_pair; aquí el club inscribe aunque las inscripciones
-- estén cerradas (la pareja llegó por WhatsApp o al mostrador) y da de baja a quien se retira.
-- Si el cuadro ya estaba armado sin resultados, se borra para volver a armarlo con la lista nueva.
-- Con resultados capturados ya no se mueve nada: el cuadro quedaría inconsistente.

create or replace function private.reset_bracket_if_unplayed(p_category_id uuid)
returns void
language plpgsql volatile
set search_path = ''
as $$
begin
  if exists (select 1 from public.tournament_matches m
             where m.category_id = p_category_id and m.winner_id is not null and not m.is_bye) then
    raise exception 'bracket_started' using errcode = 'P0001';
  end if;
  delete from public.tournament_matches where category_id = p_category_id;
end;
$$;

create or replace function public.staff_add_pair(p_category_id uuid, p_player1 text, p_player2 text, p_contact_phone text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_k public.tournament_categories;
  v_code text;
begin
  select * into v_k from public.tournament_categories where id = p_category_id for update;
  if not found or not private.is_club_member(v_k.club_id) then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
  if not private.plan_allows(v_k.club_id, 'tournaments') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_player1, ''))) < 2 or length(btrim(coalesce(p_player2, ''))) < 2 then
    raise exception 'names_required' using errcode = '22023';
  end if;
  if (select count(*) from public.tournament_entries e where e.category_id = v_k.id) >= v_k.capacity then
    raise exception 'category_full' using errcode = 'P0001';
  end if;
  perform private.reset_bracket_if_unplayed(v_k.id);
  v_code := 'T' || private.new_folio();
  insert into public.tournament_entries (club_id, category_id, player1, player2, contact_phone, code)
  values (v_k.club_id, v_k.id, btrim(p_player1), btrim(p_player2), p_contact_phone, v_code);
  return v_code;
end;
$$;

create or replace function public.staff_remove_pair(p_entry_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_e public.tournament_entries;
begin
  select * into v_e from public.tournament_entries where id = p_entry_id;
  if not found or not private.is_club_member(v_e.club_id) then
    raise exception 'entry_not_found' using errcode = 'P0002';
  end if;
  -- Bloquea la categoría para no cruzarse con quien arma el cuadro al mismo tiempo.
  perform 1 from public.tournament_categories where id = v_e.category_id for update;
  perform private.reset_bracket_if_unplayed(v_e.category_id);
  delete from public.tournament_entries where id = p_entry_id;
end;
$$;

revoke execute on function private.reset_bracket_if_unplayed(uuid) from public;
revoke execute on function public.staff_add_pair(uuid, text, text, text) from public, anon;
revoke execute on function public.staff_remove_pair(uuid) from public, anon;
grant execute on function public.staff_add_pair(uuid, text, text, text) to authenticated;
grant execute on function public.staff_remove_pair(uuid) to authenticated;
