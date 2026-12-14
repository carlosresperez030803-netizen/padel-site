-- Bloque 4 · Pagos manuales (P59), confirmación del folio (P46), Deshacer y Corregir (P72, P73)
-- Los pagos son un registro inmutable: nunca se editan ni se borran; se corrigen con un
-- movimiento negativo vinculado. El estado de la reserva se recalcula desde ese registro.

create type public.payment_method as enum ('transfer', 'cash', 'card');
create type public.payment_kind as enum ('payment', 'undo', 'correction');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id),
  booking_id uuid not null references public.bookings (id),
  kind public.payment_kind not null default 'payment',
  method public.payment_method not null,
  amount_cents bigint not null,
  -- Movimiento que anula (solo en 'undo' y 'correction'); cada pago se anula una sola vez.
  reverses_payment_id uuid unique references public.payments (id),
  reason text check (reason is null or length(btrim(reason)) between 3 and 300),
  -- Evita doble registro por doble toque o reintento de red (P66 paso 5).
  idempotency_key uuid not null,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (club_id, idempotency_key),
  check (
    (kind = 'payment' and amount_cents > 0 and reverses_payment_id is null)
    or (kind <> 'payment' and amount_cents < 0 and reverses_payment_id is not null)
  ),
  check (kind <> 'correction' or reason is not null)
);
create index payments_booking_idx on public.payments (booking_id);
create index payments_club_created_idx on public.payments (club_id, created_at);
create index payments_created_by_idx on public.payments (created_by);

alter table public.payments enable row level security;
create policy payments_member_read on public.payments for select to authenticated
  using ((select private.is_club_member(club_id)));
revoke insert, update, delete, truncate on public.payments from anon, authenticated;

-- Defensa adicional: ni siquiera con privilegios de tabla se edita o borra un pago.
create or replace function private.payments_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'payments_are_immutable' using errcode = '42501';
end;
$$;
create trigger payments_no_update before update or delete on public.payments
  for each row execute function private.payments_immutable();

-- ─── Recalcular estado de reserva y pago desde el registro ───────────────────
create or replace function private.recompute_booking(p_booking_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_paid bigint;
  v_deposit_ok boolean;
  v_status public.booking_status;
  v_pay public.payment_status;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  select coalesce(sum(amount_cents), 0) into v_paid from public.payments where booking_id = p_booking_id;

  v_deposit_ok := v_paid >= coalesce(v_b.deposit_cents, 0);
  v_status := v_b.status;

  v_pay := case
    when v_paid >= v_b.price_cents then 'paid'
    when coalesce(v_b.deposit_cents, 0) = 0 and v_paid = 0 then 'not_required'
    when v_deposit_ok and v_paid > 0 then 'deposit_received'
    else 'pending'
  end;

  if v_b.status = 'reserved' and v_deposit_ok and v_paid > 0 then
    -- P46: Apartada + anticipo completo → Confirmada.
    v_status := 'confirmed';
  elsif v_b.status = 'confirmed' and not v_deposit_ok and coalesce(v_b.deposit_cents, 0) > 0 then
    if v_b.deposit_due_at > now() then
      -- Deshacer antes del vencimiento: vuelve a Apartada con su plazo original.
      v_status := 'reserved';
    else
      -- P73: corregido después del plazo. La cancha no se libera; recepción decide.
      v_status := 'in_review';
      v_pay := 'to_review';
    end if;
  elsif v_b.status = 'in_review' then
    v_pay := 'to_review';
  elsif v_b.status in ('expired', 'cancelled') and v_paid > 0 then
    -- P27: dinero que llega a una reserva que ya no ocupa la cancha.
    v_pay := 'to_review';
  end if;

  update public.bookings
     set status = v_status, payment_status = v_pay, updated_at = now()
   where id = p_booking_id;
end;
$$;

-- ─── API: Marcar pago con un toque (P59) ─────────────────────────────────────
-- Documenta un cobro externo (transferencia validada, efectivo, terminal). No cobra nada.
create or replace function public.record_payment(
  p_booking_id uuid, p_amount_cents bigint, p_method public.payment_method, p_idempotency_key uuid
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_id uuid;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or not private.is_club_member(v_b.club_id) then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_b.status in ('hold', 'released') then
    raise exception 'booking_not_payable' using errcode = 'P0001';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 10000000 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  -- Doble toque: devuelve el mismo movimiento sin registrar otro ingreso.
  select id into v_id from public.payments
  where club_id = v_b.club_id and idempotency_key = p_idempotency_key;
  if found then
    return v_id;
  end if;

  insert into public.payments (club_id, booking_id, kind, method, amount_cents, idempotency_key, created_by)
  values (v_b.club_id, v_b.id, 'payment', p_method, p_amount_cents, p_idempotency_key, auth.uid())
  returning id into v_id;

  perform private.recompute_booking(v_b.id);
  return v_id;
end;
$$;

-- ─── API: Deshacer (mismo operador, segundos después, sin motivo) y Corregir (con motivo) ─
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

  select undo_seconds into v_undo_seconds from public.club_settings where club_id = v_p.club_id;

  if v_p.created_by = auth.uid() and now() <= v_p.created_at + make_interval(secs => v_undo_seconds) then
    v_kind := 'undo';
  else
    if p_reason is null or length(btrim(p_reason)) < 3 then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    v_kind := 'correction';
    -- Bloque 5: si el corte del día ya se cerró, se exigirá autorización del propietario.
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

-- ─── El folio público ahora muestra lo pagado ────────────────────────────────
create or replace function public.get_folio(p_public_token uuid)
returns table (
  folio text, status public.booking_status, payment_status public.payment_status,
  club_name text, club_slug text, primary_color text, timezone text, whatsapp_phone text,
  venue_name text, court_label text, starts_at timestamptz, ends_at timestamptz,
  price_cents bigint, deposit_cents bigint, paid_cents bigint,
  deposit_due_at timestamptz, transfer_instructions text, cancellation_policy text,
  player_first_name text
)
language sql stable security definer
set search_path = ''
as $$
  select b.folio, b.status, b.payment_status,
         c.name, c.slug, c.primary_color, c.timezone, c.whatsapp_phone,
         v.name, ct.label, b.starts_at, b.ends_at,
         b.price_cents, b.deposit_cents,
         coalesce((select sum(p.amount_cents) from public.payments p where p.booking_id = b.id), 0)::bigint,
         b.deposit_due_at, s.transfer_instructions, s.cancellation_policy,
         split_part(b.player_name, ' ', 1)
  from public.bookings b
  join public.clubs c on c.id = b.club_id
  join public.club_settings s on s.club_id = b.club_id
  join public.venues v on v.id = b.venue_id
  join public.courts ct on ct.id = b.court_id
  where b.public_token_hash = extensions.digest(p_public_token::text, 'sha256');
$$;

revoke execute on function private.recompute_booking(uuid) from public;
revoke execute on function private.payments_immutable() from public;
revoke execute on function public.record_payment(uuid, bigint, public.payment_method, uuid) from public, anon;
revoke execute on function public.reverse_payment(uuid, text) from public, anon;
grant execute on function public.record_payment(uuid, bigint, public.payment_method, uuid) to authenticated;
grant execute on function public.reverse_payment(uuid, text) to authenticated;
