-- Cuadro del torneo con resultados (P55, Arena).
--
-- Eliminación directa por categoría. «En vivo» = se actualiza cuando el club captura el resultado;
-- nada de marcador automático. Decisión provisional sobre V17: captura el personal del club
-- (recepción o propietario); los jugadores solo ven. Un resultado se corrige mientras el partido
-- siguiente no tenga resultado.
--
-- Posiciones: ronda 1 es la primera; el partido (r, s) manda a su ganador a (r + 1, s / 2), lado s % 2.

create table public.tournament_matches (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  category_id uuid not null,
  round smallint not null check (round between 1 and 7),
  slot smallint not null check (slot between 0 and 63),
  entry1_id uuid references public.tournament_entries (id) on delete restrict,
  entry2_id uuid references public.tournament_entries (id) on delete restrict,
  is_bye boolean not null default false,
  winner_id uuid references public.tournament_entries (id) on delete restrict,
  score text check (score is null or length(btrim(score)) between 1 and 40),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  unique (category_id, round, slot),
  check (winner_id is null or winner_id = entry1_id or winner_id = entry2_id),
  foreign key (club_id, category_id) references public.tournament_categories (club_id, id) on delete cascade
);
create index tournament_matches_club_idx on public.tournament_matches (club_id);

alter table public.tournament_matches enable row level security;
create policy matches_member_read on public.tournament_matches for select to authenticated
  using ((select private.is_club_member(club_id)));
-- Se escribe solo con las funciones de abajo.

-- Orden de siembra estándar: 1 vs último, y los mejores lugares quedan en mitades opuestas.
-- Así los descansos (byes) se reparten por todo el cuadro en vez de amontonarse.
create or replace function private.bracket_order(p_size int)
returns int[]
language plpgsql immutable
set search_path = ''
as $$
declare
  v int[] := array[1];
  v_next int[];
  v_n int := 1;
  x int;
begin
  while v_n < p_size loop
    v_n := v_n * 2;
    v_next := array[]::int[];
    foreach x in array v loop
      v_next := v_next || x || (v_n + 1 - x);
    end loop;
    v := v_next;
  end loop;
  return v;
end;
$$;

-- Lleva al ganador de un partido al siguiente (o lo quita si se borró el resultado).
create or replace function private.bracket_push(p_match public.tournament_matches)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.tournament_matches m
     set entry1_id = case when p_match.slot % 2 = 0 then p_match.winner_id else m.entry1_id end,
         entry2_id = case when p_match.slot % 2 = 1 then p_match.winner_id else m.entry2_id end,
         updated_at = now()
   where m.category_id = p_match.category_id and m.round = p_match.round + 1 and m.slot = p_match.slot / 2;
end;
$$;

-- ─── Armar (o rehacer) el cuadro de una categoría ───────────────────────────
-- Orden de las parejas: el que llega (p_entry_ids, la siembra que decida el club) o al azar.
create or replace function public.generate_bracket(p_category_id uuid, p_entry_ids uuid[] default null)
returns int
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_k public.tournament_categories;
  v_entries uuid[];
  v_n int;
  v_size int := 2;
  v_rounds int := 1;
  v_order int[];
  v_r int;
  v_s int;
  v_a uuid;
  v_b uuid;
  v_m public.tournament_matches;
begin
  select * into v_k from public.tournament_categories where id = p_category_id for update;
  if not found or not private.is_club_member(v_k.club_id) then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
  if not private.plan_allows(v_k.club_id, 'tournaments') then
    raise exception 'feature_not_in_plan' using errcode = '42501';
  end if;
  if exists (select 1 from public.tournament_matches m where m.category_id = p_category_id and m.winner_id is not null and not m.is_bye) then
    raise exception 'bracket_started' using errcode = 'P0001';
  end if;

  if p_entry_ids is not null then
    if (select count(distinct x) from unnest(p_entry_ids) x) <> cardinality(p_entry_ids)
       or (select count(*) from public.tournament_entries e where e.category_id = p_category_id) <> cardinality(p_entry_ids)
       or exists (select 1 from unnest(p_entry_ids) x where not exists (select 1 from public.tournament_entries e where e.id = x and e.category_id = p_category_id)) then
      raise exception 'invalid_seeding' using errcode = '22023';
    end if;
    v_entries := p_entry_ids;
  else
    select array_agg(e.id order by random()) into v_entries from public.tournament_entries e where e.category_id = p_category_id;
  end if;
  v_n := coalesce(cardinality(v_entries), 0);
  if v_n < 2 then
    raise exception 'not_enough_pairs' using errcode = 'P0001';
  end if;
  while v_size < v_n loop v_size := v_size * 2; v_rounds := v_rounds + 1; end loop;

  delete from public.tournament_matches where category_id = p_category_id;

  for v_r in 1..v_rounds loop
    for v_s in 0..(v_size / (2 ^ v_r))::int - 1 loop
      insert into public.tournament_matches (club_id, category_id, round, slot, updated_by)
      values (v_k.club_id, p_category_id, v_r, v_s, auth.uid());
    end loop;
  end loop;

  -- Primera ronda: la posición i del cuadro recibe la siembra v_order[i]; las siembras que no
  -- existen son descansos y su rival pasa directo.
  v_order := private.bracket_order(v_size);
  for v_s in 0..v_size / 2 - 1 loop
    v_a := case when v_order[2 * v_s + 1] <= v_n then v_entries[v_order[2 * v_s + 1]] end;
    v_b := case when v_order[2 * v_s + 2] <= v_n then v_entries[v_order[2 * v_s + 2]] end;
    update public.tournament_matches m
       set entry1_id = v_a, entry2_id = v_b, is_bye = (v_a is null or v_b is null), winner_id = coalesce(case when v_a is null or v_b is null then coalesce(v_a, v_b) end, null)
     where m.category_id = p_category_id and m.round = 1 and m.slot = v_s
     returning * into v_m;
    if v_m.winner_id is not null then perform private.bracket_push(v_m); end if;
  end loop;

  update public.tournaments set registration_open = false where id = v_k.tournament_id;
  return v_size;
end;
$$;

-- ─── Capturar o corregir un resultado ───────────────────────────────────────
create or replace function public.record_match_result(p_match_id uuid, p_winner_id uuid, p_score text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m public.tournament_matches;
begin
  select * into v_m from public.tournament_matches where id = p_match_id for update;
  if not found or not private.is_club_member(v_m.club_id) then
    raise exception 'match_not_found' using errcode = 'P0002';
  end if;
  if v_m.is_bye then
    raise exception 'match_is_bye' using errcode = 'P0001';
  end if;
  if v_m.entry1_id is null or v_m.entry2_id is null then
    raise exception 'match_not_ready' using errcode = 'P0001';
  end if;
  if p_winner_id is not null and p_winner_id not in (v_m.entry1_id, v_m.entry2_id) then
    raise exception 'invalid_winner' using errcode = '22023';
  end if;
  -- Si el siguiente partido ya tiene resultado, primero hay que borrar ese.
  if v_m.winner_id is distinct from p_winner_id and exists (
    select 1 from public.tournament_matches n
     where n.category_id = v_m.category_id and n.round = v_m.round + 1 and n.slot = v_m.slot / 2 and n.winner_id is not null) then
    raise exception 'next_match_played' using errcode = 'P0001';
  end if;

  update public.tournament_matches
     set winner_id = p_winner_id,
         score = case when p_winner_id is null then null else nullif(btrim(p_score), '') end,
         updated_at = now(), updated_by = auth.uid()
   where id = v_m.id
   returning * into v_m;
  perform private.bracket_push(v_m);
end;
$$;

-- ─── Cuadros públicos de un club (sin teléfonos) ────────────────────────────
create or replace function public.club_brackets(p_club_id uuid)
returns table (
  tournament_id uuid, tournament text, starts_on date, category_id uuid, category text,
  round smallint, slot smallint, pair1 text, pair2 text, is_bye boolean, winner smallint, score text, updated_at timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select t.id, t.name, t.starts_on, k.id, k.name, m.round, m.slot,
         e1.player1 || ' / ' || e1.player2, e2.player1 || ' / ' || e2.player2, m.is_bye,
         case when m.winner_id is null then null when m.winner_id = m.entry1_id then 1 else 2 end::smallint,
         m.score, m.updated_at
    from public.tournament_matches m
    join public.tournament_categories k on k.id = m.category_id
    join public.tournaments t on t.id = k.tournament_id
    join public.clubs c on c.id = t.club_id and c.is_active
    left join public.tournament_entries e1 on e1.id = m.entry1_id
    left join public.tournament_entries e2 on e2.id = m.entry2_id
   where t.club_id = p_club_id and private.plan_allows(t.club_id, 'tournaments')
     and t.starts_on >= (now() at time zone c.timezone)::date - 30
   order by t.starts_on, k.name, m.round, m.slot;
$$;

revoke execute on function public.generate_bracket(uuid, uuid[]) from public, anon;
revoke execute on function public.record_match_result(uuid, uuid, text) from public, anon;
grant execute on function public.generate_bracket(uuid, uuid[]) to authenticated;
grant execute on function public.record_match_result(uuid, uuid, text) to authenticated;
grant execute on function public.club_brackets(uuid) to anon, authenticated;
