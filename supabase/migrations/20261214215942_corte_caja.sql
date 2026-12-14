-- Bloque 5 · Corte del día (P58, P68, P76) y corrección tras el corte (P72)
-- El día de un movimiento es su fecha en la zona del club. El corte guarda una foto
-- de lo esperado y de lo declarado; no se edita ni se borra.

-- Orden exacto de captura (dos pagos en la misma transacción comparten created_at).
alter table public.payments add column seq bigint generated always as identity;
create index payments_booking_seq_idx on public.payments (booking_id, seq);

-- ─── Corte cerrado ──────────────────────────────────────────────────────────
create table public.cash_closes (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id),
  business_date date not null,
  note text check (note is null or length(btrim(note)) between 3 and 500),
  closed_by uuid not null references auth.users (id),
  closed_at timestamptz not null default now(),
  unique (club_id, business_date),
  unique (id, club_id)
);

create table public.cash_close_lines (
  close_id uuid not null,
  club_id uuid not null,
  method public.payment_method not null,
  expected_cents bigint not null,
  -- Efectivo y terminal: lo contado. Transferencia: lo visto en el estado de cuenta;
  -- null = «Pendiente de verificar» (P76).
  declared_cents bigint check (declared_cents is null or declared_cents >= 0),
  note text check (note is null or length(btrim(note)) between 3 and 300),
  primary key (close_id, method),
  foreign key (close_id, club_id) references public.cash_closes (id, club_id),
  check (method = 'transfer' or declared_cents is not null),
  -- Cada forma de pago con diferencia necesita explicación (P58).
  check (declared_cents is null or declared_cents = expected_cents or note is not null)
);
create index cash_close_lines_club_idx on public.cash_close_lines (club_id);

alter table public.cash_closes enable row level security;
alter table public.cash_close_lines enable row level security;
create policy cash_closes_member_read on public.cash_closes for select to authenticated
  using ((select private.is_club_member(club_id)));
create policy cash_close_lines_member_read on public.cash_close_lines for select to authenticated
  using ((select private.is_club_member(club_id)));
revoke insert, update, delete, truncate on public.cash_closes, public.cash_close_lines from anon, authenticated;

create or replace function private.cash_close_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'cash_close_immutable' using errcode = '42501';
end;
$$;
create trigger cash_closes_no_update before update or delete on public.cash_closes
  for each row execute function private.cash_close_immutable();
create trigger cash_close_lines_no_update before update or delete on public.cash_close_lines
  for each row execute function private.cash_close_immutable();

-- ─── Movimientos de un día, separados en anticipo y saldo ───────────────────
-- La parte de anticipo de un pago es lo que faltaba para cubrir el anticipo justo
-- antes de ese pago. Un Deshacer o una Corrección resta en la misma proporción que
-- el pago que anula, y cuenta en el día en que se hizo.
create or replace function private.day_movements(p_club_id uuid, p_date date)
returns table (method public.payment_method, deposit_cents bigint, balance_cents bigint)
language sql stable security definer
set search_path = ''
as $$
  with tz as (
    select timezone from public.clubs where id = p_club_id
  ),
  classified as (
    select p.id, p.seq, p.created_at, p.kind, p.method, p.amount_cents, p.reverses_payment_id,
           case when p.kind = 'payment' then
             least(p.amount_cents, greatest(coalesce(b.deposit_cents, 0) - coalesce((
               select sum(q.amount_cents) from public.payments q
               where q.booking_id = p.booking_id and q.seq < p.seq
             ), 0), 0))
           end as deposit_part
    from public.payments p
    join public.bookings b on b.id = p.booking_id
    where p.club_id = p_club_id
  ),
  day as (
    select c.method, c.amount_cents,
           case when c.kind = 'payment' then c.deposit_part
                else -(select o.deposit_part from classified o where o.id = c.reverses_payment_id) end as deposit_part
    from classified c, tz
    where (c.created_at at time zone tz.timezone)::date = p_date
  )
  select m.method,
         coalesce(sum(d.deposit_part), 0)::bigint,
         coalesce(sum(d.amount_cents - d.deposit_part), 0)::bigint
  from unnest(enum_range(null::public.payment_method)) as m (method)
  left join day d on d.method = m.method
  group by m.method
  order by m.method;
$$;

-- ─── API: resumen del día (P58) ─────────────────────────────────────────────
create or replace function public.get_cash_day(p_club_id uuid, p_date date)
returns table (
  method public.payment_method, deposit_cents bigint, balance_cents bigint, expected_cents bigint,
  closed_expected_cents bigint, declared_cents bigint, note text
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.is_club_member(p_club_id) then
    raise exception 'club_not_found' using errcode = 'P0002';
  end if;
  return query
    select m.method, m.deposit_cents, m.balance_cents, m.deposit_cents + m.balance_cents,
           l.expected_cents, l.declared_cents, l.note
    from private.day_movements(p_club_id, p_date) m
    left join public.cash_closes c on c.club_id = p_club_id and c.business_date = p_date
    left join public.cash_close_lines l on l.close_id = c.id and l.method = m.method;
end;
$$;

-- ─── API: cerrar el corte (P58, P68) ────────────────────────────────────────
-- p_declared: {"cash": 28000, "card": 0, "transfer": 15000 | null}
-- p_notes:    {"cash": "Faltan $20, se revisa mañana"} — obligatoria donde hay diferencia.
create or replace function public.close_cash_day(
  p_club_id uuid, p_date date, p_declared jsonb, p_notes jsonb default '{}'::jsonb, p_note text default null
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_id uuid;
  v_m record;
  v_declared bigint;
  v_note text;
begin
  if not private.is_club_member(p_club_id) then
    raise exception 'club_not_found' using errcode = 'P0002';
  end if;
  select timezone into v_tz from public.clubs where id = p_club_id;
  if p_date > (now() at time zone v_tz)::date then
    raise exception 'future_day' using errcode = '22023';
  end if;
  -- Un corte por día; el bloqueo evita dos cierres simultáneos.
  perform pg_advisory_xact_lock(hashtextextended(p_club_id::text || p_date::text, 0));
  if exists (select 1 from public.cash_closes where club_id = p_club_id and business_date = p_date) then
    raise exception 'day_already_closed' using errcode = 'P0001';
  end if;

  insert into public.cash_closes (club_id, business_date, note, closed_by)
  values (p_club_id, p_date, nullif(btrim(p_note), ''), auth.uid())
  returning id into v_id;

  for v_m in select * from private.day_movements(p_club_id, p_date) loop
    if p_declared ? v_m.method::text and jsonb_typeof(p_declared -> v_m.method::text) = 'number' then
      v_declared := (p_declared ->> v_m.method::text)::bigint;
    elsif v_m.method = 'transfer' then
      v_declared := null; -- Pendiente de verificar
    else
      raise exception 'declared_required' using errcode = '22023';
    end if;
    v_note := nullif(btrim(p_notes ->> v_m.method::text), '');
    if v_declared is not null and v_declared <> v_m.deposit_cents + v_m.balance_cents and v_note is null then
      raise exception 'difference_note_required' using errcode = '22023';
    end if;
    insert into public.cash_close_lines (close_id, club_id, method, expected_cents, declared_cents, note)
    values (v_id, p_club_id, v_m.method, v_m.deposit_cents + v_m.balance_cents, v_declared, v_note);
  end loop;
  return v_id;
end;
$$;

-- ─── P72: tras el corte, la corrección la autoriza el propietario ───────────
create or replace function public.reverse_payment(p_payment_id uuid, p_reason text default null)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_p public.payments;
  v_undo_seconds int;
  v_kind public.payment_kind;
  v_id uuid;
  v_tz text;
begin
  select * into v_p from public.payments where id = p_payment_id;
  if not found or not private.is_club_member(v_p.club_id) then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  if v_p.kind <> 'payment' then
    raise exception 'not_reversible' using errcode = 'P0001';
  end if;
  perform 1 from public.bookings where id = v_p.booking_id for update;
  if exists (select 1 from public.payments where reverses_payment_id = v_p.id) then
    raise exception 'already_reversed' using errcode = 'P0001';
  end if;

  select timezone into v_tz from public.clubs where id = v_p.club_id;
  if exists (
    select 1 from public.cash_closes
    where club_id = v_p.club_id and business_date = (v_p.created_at at time zone v_tz)::date
  ) and not private.is_club_owner(v_p.club_id) then
    raise exception 'owner_authorization_required' using errcode = '42501';
  end if;

  select undo_seconds into v_undo_seconds from public.club_settings where club_id = v_p.club_id;

  if v_p.created_by = auth.uid() and now() <= v_p.created_at + make_interval(secs => v_undo_seconds) then
    v_kind := 'undo';
  else
    if p_reason is null or length(btrim(p_reason)) < 3 then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    v_kind := 'correction';
  end if;

  insert into public.payments (
    club_id, booking_id, kind, method, amount_cents, reverses_payment_id, reason, idempotency_key, created_by
  ) values (
    v_p.club_id, v_p.booking_id, v_kind, v_p.method, -v_p.amount_cents, v_p.id,
    case when v_kind = 'correction' then btrim(p_reason) end, gen_random_uuid(), auth.uid()
  ) returning id into v_id;

  perform private.recompute_booking(v_p.booking_id);
  return v_id;
end;
$$;

revoke execute on function private.day_movements(uuid, date), private.cash_close_immutable() from public;
revoke execute on function public.get_cash_day(uuid, date), public.close_cash_day(uuid, date, jsonb, jsonb, text) from public, anon;
grant execute on function public.get_cash_day(uuid, date), public.close_cash_day(uuid, date, jsonb, jsonb, text) to authenticated;
