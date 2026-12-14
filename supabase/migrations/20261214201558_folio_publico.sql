-- Bloque 3 · Folio público de Directa (P11, P07, P46)
-- Retención → Apartada con datos mínimos del jugador; folio con enlace secreto propio.

alter table public.bookings
  add column folio text,
  add column public_token_hash bytea unique,
  add column player_name text check (length(player_name) between 2 and 80),
  add column player_phone text check (player_phone ~ '^\+[1-9][0-9]{9,14}$'),
  add column deposit_cents bigint check (deposit_cents >= 0),
  add column deposit_due_at timestamptz,
  add constraint bookings_folio_unique unique (club_id, folio),
  add constraint bookings_folio_when_booked check (
    status in ('hold', 'released') or (folio is not null and public_token_hash is not null)
  );

-- ─── Utilidades ──────────────────────────────────────────────────────────────

-- Anticipo según la política del club (V04). Porcentual se redondea al peso hacia arriba.
create or replace function private.deposit_for(p_club_id uuid, p_price_cents bigint)
returns bigint
language sql stable
set search_path = ''
as $$
  select case s.deposit_mode
    when 'fixed' then least(s.deposit_fixed_cents, p_price_cents)
    when 'percent' then least(p_price_cents, ceil(p_price_cents * s.deposit_percent / 100.0 / 100.0)::bigint * 100)
    else 0
  end
  from public.club_settings s where s.club_id = p_club_id;
$$;

-- Folio corto y legible, sin caracteres ambiguos (0/O, 1/I).
create or replace function private.new_folio()
returns text
language sql volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, 6);
$$;

-- ─── API: datos públicos del club para la página de reservas ─────────────────
create or replace function public.get_public_club(p_slug text)
returns table (
  club_id uuid, name text, plan public.plan_tier, timezone text,
  logo_url text, primary_color text, whatsapp_phone text,
  venue_id uuid, venue_name text,
  allowed_durations_minutes smallint[], deposit_mode public.deposit_mode,
  deposit_fixed_cents bigint, deposit_percent smallint,
  hold_minutes_web smallint, cancellation_policy text
)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.plan, c.timezone, c.logo_url, c.primary_color, c.whatsapp_phone,
         v.id, v.name,
         s.allowed_durations_minutes, s.deposit_mode, s.deposit_fixed_cents, s.deposit_percent,
         s.hold_minutes_web, s.cancellation_policy
  from public.clubs c
  join public.club_settings s on s.club_id = c.id
  join public.venues v on v.club_id = c.id and v.is_active
  where c.slug = p_slug and c.is_active
  order by v.name;
$$;

-- ─── API: convertir la retención en reserva apartada ─────────────────────────
-- Enviar una retención vencida no crea folio ni desplaza a nadie (P45).
create or replace function public.submit_hold(
  p_hold_id uuid, p_hold_token uuid, p_player_name text, p_player_phone text
)
returns table (folio text, public_token uuid)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_settings public.club_settings;
  v_deposit bigint;
  v_token uuid := gen_random_uuid();
  v_folio text;
begin
  select * into v_b from public.bookings b
  where b.id = p_hold_id and b.hold_token_hash = extensions.digest(p_hold_token::text, 'sha256')
  for update;

  if not found or v_b.status <> 'hold' then
    raise exception 'hold_not_available' using errcode = 'P0001';
  end if;
  if v_b.hold_expires_at <= now() then
    raise exception 'hold_expired' using errcode = 'P0001';
  end if;

  select * into v_settings from public.club_settings s where s.club_id = v_b.club_id;
  v_deposit := private.deposit_for(v_b.club_id, v_b.price_cents);

  loop
    v_folio := private.new_folio();
    exit when not exists (
      select 1 from public.bookings b where b.club_id = v_b.club_id and b.folio = v_folio
    );
  end loop;

  update public.bookings b set
    status = case when v_deposit = 0 then 'confirmed' else 'reserved' end::public.booking_status,
    payment_status = case when v_deposit = 0 then 'not_required' else 'pending' end::public.payment_status,
    folio = v_folio,
    public_token_hash = extensions.digest(v_token::text, 'sha256'),
    player_name = btrim(p_player_name),
    player_phone = p_player_phone,
    deposit_cents = v_deposit,
    deposit_due_at = case when v_deposit = 0 then null
      else least(now() + make_interval(hours => v_settings.deposit_deadline_hours), v_b.starts_at) end,
    hold_expires_at = null,
    hold_token_hash = null,
    updated_at = now()
  where b.id = v_b.id;

  return query select v_folio, v_token;
end;
$$;

-- ─── API: consultar un folio con su enlace secreto ───────────────────────────
-- Solo lo necesario para el comprobante. El teléfono no se devuelve.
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
         0::bigint, -- Pagos registrados: llegan en el bloque 4 (P59).
         b.deposit_due_at, s.transfer_instructions, s.cancellation_policy,
         split_part(b.player_name, ' ', 1)
  from public.bookings b
  join public.clubs c on c.id = b.club_id
  join public.club_settings s on s.club_id = b.club_id
  join public.venues v on v.id = b.venue_id
  join public.courts ct on ct.id = b.court_id
  where b.public_token_hash = extensions.digest(p_public_token::text, 'sha256');
$$;

revoke execute on function private.deposit_for(uuid, bigint) from public;
revoke execute on function private.new_folio() from public;
revoke execute on function public.get_public_club(text) from public;
revoke execute on function public.submit_hold(uuid, uuid, text, text) from public;
revoke execute on function public.get_folio(uuid) from public;
grant execute on function public.get_public_club(text) to anon, authenticated;
grant execute on function public.submit_hold(uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.get_folio(uuid) to anon, authenticated;
