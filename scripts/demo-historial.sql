-- Historial de demostración para un club: reservas, pagos, equipo e inscripciones de los últimos N días.
-- Sirve para que los reportes de una demo no salgan en ceros. NUNCA correr en el club real de un cliente.
-- Uso:  psql -v slug=lajaula-club -v dias=90 -f scripts/demo-historial.sql
-- Las reservas quedan marcadas con folio que empieza con «D» y jugadores «(demo)» para poder borrarlas:
--   delete … where folio like 'D%' and player_name like '%(demo)'  (pagos primero; ver al final).

\set ON_ERROR_STOP on
select set_config('demo.slug', :'slug', false), set_config('demo.dias', :'dias', false);

do $$
declare
  v_club public.clubs%rowtype;
  v_venue uuid;
  v_owner uuid;
  v_item record;
  v_court record;
  v_tz text;
  d date;
  wd int;
  h numeric;
  o record;
  p numeric;
  v_start timestamptz;
  v_price bigint;
  v_extra bigint;
  v_status public.booking_status;
  v_pay public.payment_status;
  v_id uuid;
  v_name text;
  v_phone text;
  v_n int := 0;
  k record;
  e int;
  names text[] := array['Ana','Luis','Sofía','Diego','Valeria','Carlos','Mariana','Jorge','Fernanda','Andrés','Paola','Ricardo','Daniela','Emilio','Regina','Pablo','Lucía','Rodrigo','Camila','Héctor','Ximena','Marco','Renata','Iván'];
  lasts text[] := array['Pérez','Canché','Gómez','Pech','Martínez','Herrera','Chan','López','Ruiz','Ek','Torres','May','Castro','Dzul','Vega'];
begin
  select * into v_club from public.clubs where slug = current_setting('demo.slug');
  if not found then raise exception 'No existe el club %', current_setting('demo.slug'); end if;
  select id into v_venue from public.venues where club_id = v_club.id and is_active order by name limit 1;
  v_tz := coalesce(v_club.timezone, 'America/Merida');
  select user_id into v_owner from public.club_members where club_id = v_club.id and role = 'owner' limit 1;
  select id, price_cents into v_item from public.equipment_items where club_id = v_club.id and is_active order by price_cents limit 1;
  perform setseed(0.42);

  for d in select generate_series((now() at time zone v_tz)::date - current_setting('demo.dias')::int, (now() at time zone v_tz)::date - 1, '1 day')::date loop
    wd := extract(dow from d);
    for v_court in select id from public.courts where club_id = v_club.id and is_active order by assign_order loop
      for o in select opens_at, closes_at from public.opening_hours where club_id = v_club.id and weekday = wd loop
        h := extract(epoch from o.opens_at) / 3600;
        while h + 1.5 <= (case when o.closes_at <= o.opens_at then 24 else extract(epoch from o.closes_at) / 3600 end) loop
          -- Más demanda en la tarde-noche y en fines de semana por la mañana.
          p := case when h >= 18 then 0.78 when h >= 17 then 0.6 when wd in (0, 6) and h < 13 then 0.55 when h < 9 then 0.3 else 0.18 end;
          if random() < p then
            v_start := (d::text || ' ' || lpad(floor(h)::int::text, 2, '0') || ':' || lpad(((h - floor(h)) * 60)::int::text, 2, '0'))::timestamp at time zone v_tz;
            select price_cents into v_price from public.rates r
             where r.club_id = v_club.id and wd = any (r.weekdays) and r.duration_minutes = 90
               and (v_start at time zone v_tz)::time >= r.starts_at and (v_start at time zone v_tz)::time < r.ends_at
             order by r.starts_at desc limit 1;
            v_price := coalesce(v_price, 55000);
            v_extra := case when v_item.id is not null and random() < 0.22 then v_item.price_cents else 0 end;
            v_status := case when random() < 0.05 then 'cancelled' when random() < 0.035 then 'no_show' else 'completed' end;
            v_pay := case when v_status = 'cancelled' then 'refunded' when v_status = 'no_show' then 'deposit_received' else 'paid' end;
            v_name := names[1 + floor(random() * array_length(names, 1))::int] || ' ' || lasts[1 + floor(random() * array_length(lasts, 1))::int] || ' (demo)';
            v_phone := '+52999' || lpad(floor(random() * 10000000)::int::text, 7, '0');
            insert into public.bookings (club_id, venue_id, court_id, channel, status, payment_status, starts_at, ends_at, occupied,
              price_cents, extras_cents, player_name, player_phone, folio, public_token_hash, deposit_cents, created_at, created_by)
            values (v_club.id, v_venue, v_court.id, case when random() < 0.62 then 'web' else 'reception' end::public.booking_channel, v_status, v_pay,
              v_start, v_start + interval '90 minutes', tstzrange(v_start, v_start + interval '90 minutes'),
              v_price + v_extra, v_extra, v_name, v_phone, 'D' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)), extensions.digest(gen_random_uuid()::text, 'sha256'), 15000,
              v_start - (random() * interval '3 days'), v_owner)
            returning id into v_id;
            if v_extra > 0 then
              insert into public.booking_equipment (club_id, booking_id, item_id, quantity, unit_price_cents) values (v_club.id, v_id, v_item.id, 1, v_item.price_cents);
            end if;
            if v_status <> 'cancelled' then
              insert into public.payments (club_id, booking_id, method, amount_cents, idempotency_key, created_by, created_at)
              values (v_club.id, v_id, 'transfer', 15000, gen_random_uuid(), v_owner, v_start - (random() * interval '2 days'));
              if v_status = 'completed' then
                insert into public.payments (club_id, booking_id, method, amount_cents, idempotency_key, created_by, created_at)
                values (v_club.id, v_id, case when random() < 0.6 then 'cash' else 'card' end::public.payment_method, v_price + v_extra - 15000, gen_random_uuid(), v_owner, v_start + interval '80 minutes');
              end if;
            end if;
            v_n := v_n + 1;
          end if;
          h := h + 1.5;
        end loop;
      end loop;
    end loop;

    -- Inscripciones a clases pasadas (planes con clases).
    for k in select id, capacity from public.classes where club_id = v_club.id and is_active and weekday = wd loop
      for e in 1 .. (2 + floor(random() * greatest(1, k.capacity - 1)))::int loop
        insert into public.class_enrollments (club_id, class_id, session_date, player_name, player_phone, code, created_at)
        values (v_club.id, k.id, d, names[1 + floor(random() * array_length(names, 1))::int] || ' (demo)',
          '+52999' || lpad(floor(random() * 10000000)::int::text, 7, '0'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 7)), d - 2)
        on conflict do nothing;
      end loop;
    end loop;
  end loop;
  raise notice 'Reservas de demostración creadas: %', v_n;
end $$;

-- Para borrar el historial de demostración de un club:
-- delete from public.booking_equipment where booking_id in (select id from public.bookings where folio like 'D%' and player_name like '%(demo)');
-- (los pagos son inmutables: en un club real no se borran; en la demo, el dueño de la base puede desactivar el disparador payments_no_update)
