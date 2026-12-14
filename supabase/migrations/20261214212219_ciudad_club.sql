-- Identidad del club (D-18): ciudad que se muestra en el encabezado («MÉRIDA, YUC.»).
alter table public.clubs add column city text check (length(city) between 2 and 60);

drop function public.get_public_club(text);
create function public.get_public_club(p_slug text)
returns table (
  club_id uuid, name text, plan public.plan_tier, timezone text, city text,
  logo_url text, primary_color text, whatsapp_phone text,
  venue_id uuid, venue_name text,
  allowed_durations_minutes smallint[], deposit_mode public.deposit_mode,
  deposit_fixed_cents bigint, deposit_percent smallint,
  hold_minutes_web smallint, cancellation_policy text
)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.plan, c.timezone, c.city, c.logo_url, c.primary_color, c.whatsapp_phone,
         v.id, v.name,
         s.allowed_durations_minutes, s.deposit_mode, s.deposit_fixed_cents, s.deposit_percent,
         s.hold_minutes_web, s.cancellation_policy
  from public.clubs c
  join public.club_settings s on s.club_id = c.id
  join public.venues v on v.club_id = c.id and v.is_active
  where c.slug = p_slug and c.is_active
  order by v.name;
$$;
revoke execute on function public.get_public_club(text) from public;
grant execute on function public.get_public_club(text) to anon, authenticated;

-- El folio también muestra la ciudad.
drop function public.get_folio(uuid);
create function public.get_folio(p_public_token uuid)
returns table (
  folio text, status public.booking_status, payment_status public.payment_status,
  club_name text, club_slug text, city text, primary_color text, timezone text, whatsapp_phone text,
  venue_name text, court_label text, starts_at timestamptz, ends_at timestamptz,
  price_cents bigint, deposit_cents bigint, paid_cents bigint,
  deposit_due_at timestamptz, transfer_instructions text, cancellation_policy text,
  player_first_name text
)
language sql stable security definer
set search_path = ''
as $$
  select b.folio, b.status, b.payment_status,
         c.name, c.slug, c.city, c.primary_color, c.timezone, c.whatsapp_phone,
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
revoke execute on function public.get_folio(uuid) from public;
grant execute on function public.get_folio(uuid) to anon, authenticated;
