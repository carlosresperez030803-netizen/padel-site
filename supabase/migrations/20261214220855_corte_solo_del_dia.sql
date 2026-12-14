-- Revisión del bloque 5: el corte solo lee las reservas que tuvieron movimientos ese día,
-- no todo el historial del club (antes crecía con cada pago registrado).
create index if not exists payments_club_day_idx on public.payments (club_id, created_at, booking_id);

create or replace function private.day_movements(p_club_id uuid, p_date date)
returns table (method public.payment_method, deposit_cents bigint, balance_cents bigint)
language sql stable security definer
set search_path = ''
as $$
  with bounds as (
    select (p_date::timestamp at time zone c.timezone) as day_start,
           ((p_date + 1)::timestamp at time zone c.timezone) as day_end
    from public.clubs c where c.id = p_club_id
  ),
  touched as (
    select distinct p.booking_id
    from public.payments p, bounds
    where p.club_id = p_club_id and p.created_at >= bounds.day_start and p.created_at < bounds.day_end
  ),
  classified as (
    select p.id, p.created_at, p.kind, p.method, p.amount_cents, p.reverses_payment_id,
           case when p.kind = 'payment' then
             least(p.amount_cents, greatest(coalesce(b.deposit_cents, 0) - coalesce((
               select sum(q.amount_cents) from public.payments q
               where q.booking_id = p.booking_id and q.seq < p.seq
             ), 0), 0))
           end as deposit_part
    from public.payments p
    join touched t on t.booking_id = p.booking_id
    join public.bookings b on b.id = p.booking_id
  ),
  day as (
    select c.method, c.amount_cents,
           case when c.kind = 'payment' then c.deposit_part
                else -(select o.deposit_part from classified o where o.id = c.reverses_payment_id) end as deposit_part
    from classified c, bounds
    where c.created_at >= bounds.day_start and c.created_at < bounds.day_end
  )
  select m.method,
         coalesce(sum(d.deposit_part), 0)::bigint,
         coalesce(sum(d.amount_cents - d.deposit_part), 0)::bigint
  from unnest(enum_range(null::public.payment_method)) as m (method)
  left join day d on d.method = m.method
  group by m.method
  order by m.method;
$$;
revoke execute on function private.day_movements(uuid, date) from public;
