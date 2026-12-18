-- Bloque 19 · Folio: datos bancarios claros (P76) y el jugador puede liberar su apartado sin pagar.

-- Datos para transferir, separados para poder copiarlos uno por uno desde el folio.
alter table public.club_settings
  add column bank_name text check (char_length(bank_name) between 2 and 60),
  add column bank_holder text check (char_length(bank_holder) between 2 and 90),
  add column bank_clabe text check (bank_clabe ~ '^[0-9]{18}$');

drop function public.get_folio(uuid);
create function public.get_folio(p_public_token uuid)
returns table (
  folio text, status public.booking_status, payment_status public.payment_status,
  club_name text, club_slug text, city text, primary_color text, timezone text, whatsapp_phone text,
  venue_name text, court_label text, starts_at timestamptz, ends_at timestamptz,
  price_cents bigint, deposit_cents bigint, paid_cents bigint,
  deposit_due_at timestamptz, transfer_instructions text, cancellation_policy text,
  player_first_name text, bank_name text, bank_holder text, bank_clabe text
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
         split_part(b.player_name, ' ', 1), s.bank_name, s.bank_holder, s.bank_clabe
  from public.bookings b
  join public.clubs c on c.id = b.club_id
  join public.club_settings s on s.club_id = b.club_id
  join public.venues v on v.id = b.venue_id
  join public.courts ct on ct.id = b.court_id
  where b.public_token_hash = extensions.digest(p_public_token::text, 'sha256');
$$;
revoke execute on function public.get_folio(uuid) from public;
grant execute on function public.get_folio(uuid) to anon, authenticated;

-- Quien tiene el enlace del folio puede soltar la cancha mientras siga apartada y sin ningún pago.
-- Con dinero de por medio, cancela el club (P72: el historial de pagos no se toca desde fuera).
create function public.player_release_hold(p_public_token uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings
  where public_token_hash = extensions.digest(p_public_token::text, 'sha256')
  for update;
  if not found then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if v_b.status <> 'reserved' or exists (select 1 from public.payments p where p.booking_id = v_b.id) then
    raise exception 'not_releasable' using errcode = 'P0001';
  end if;
  perform private.log_event(v_b, 'cancelled', 'cancelled', 'El jugador liberó la cancha desde su folio');
  update public.bookings
     set status = 'cancelled', status_reason = 'El jugador liberó la cancha desde su folio', updated_at = now()
   where id = v_b.id;
  perform private.recompute_booking(v_b.id);
end;
$$;
revoke execute on function public.player_release_hold(uuid) from public;
grant execute on function public.player_release_hold(uuid) to anon, authenticated;
