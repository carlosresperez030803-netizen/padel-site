-- Bloque 21 · «Mis reservas» sin basura: lo jugado o cancelado sale de la lista una semana después.
-- Mismo resultado que antes; solo cambia qué filas se devuelven.
create or replace function public.player_bookings(p_club_id uuid, p_phone text)
returns table (
  booking_id uuid, folio text, starts_at timestamptz, ends_at timestamptz, court_label text,
  status public.booking_status, payment_status public.payment_status, price_cents bigint, extras_cents bigint,
  paid_cents bigint, deposit_cents bigint, deposit_due_at timestamptz, player_name text,
  can_change boolean, change_note text
)
language sql stable security definer
set search_path = ''
as $$
  with s as (select * from public.club_settings where club_id = p_club_id),
  b as (
    select b.*, (select coalesce(sum(p.amount_cents), 0) from public.payments p where p.booking_id = b.id)::bigint as paid,
           (select count(*) from public.booking_events e where e.booking_id = b.id and e.kind = 'rescheduled') as moves
      from public.bookings b
     where b.club_id = p_club_id and b.player_phone = p_phone
       and b.status in ('reserved', 'confirmed', 'in_review', 'completed', 'no_show', 'cancelled', 'expired')
       and (
         (b.status in ('cancelled', 'expired') and b.updated_at > now() - interval '7 days')
         or (b.status not in ('cancelled', 'expired') and b.ends_at > now() - interval '7 days')
       )
       and private.plan_allows(p_club_id, 'my_bookings')
  )
  select b.id, b.folio, b.starts_at, b.ends_at, c.label, b.status, b.payment_status, b.price_cents, b.extras_cents,
         b.paid, b.deposit_cents, b.deposit_due_at, b.player_name,
         (b.status in ('reserved', 'confirmed') and b.fixed_slot_id is null and b.extras_cents = 0
          and b.starts_at - now() > make_interval(hours => (select reschedule_hours from s))
          and b.moves < (select reschedule_max from s)),
         case
           when b.status not in ('reserved', 'confirmed') then null
           when b.fixed_slot_id is not null then 'Es parte de tu turno fijo: pide el cambio al club.'
           when b.extras_cents > 0 then 'Tiene equipo rentado: pide el cambio al club.'
           when b.moves >= (select reschedule_max from s) then 'Ya usaste tu cambio de horario. Escribe al club.'
           when b.starts_at - now() <= make_interval(hours => (select reschedule_hours from s))
             then 'Los cambios se hacen hasta ' || (select reschedule_hours from s) || ' horas antes. Escribe al club.'
         end
    from b join public.courts c on c.id = b.court_id
   order by b.starts_at desc;
$$;

