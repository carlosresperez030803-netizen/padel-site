-- Bloque 3 · Retención → Apartada con folio y enlace propio.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create temp table h as
  select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
create temp table f (folio text, public_token uuid);
grant all on h, f to anon, service_role;

set local role service_role; -- el servidor de la app, en nombre del jugador
select is((select count(*) from public.get_public_club('ceiba-padel'))::int, 1, 'datos públicos del club por su enlace');
select is((select name from public.get_public_club('no-existe')), null, 'club inexistente no devuelve nada');

select throws_ok(format('select * from public.submit_hold(%L, %L, %L, %L)', (select hold_id from h), gen_random_uuid(), 'Ana López', '+529991234567'),
  'P0001', 'hold_not_available', 'sin el token correcto no se aparta');
select throws_ok(format('select * from public.submit_hold(%L, %L, %L, %L)', (select hold_id from h), (select hold_token from h), 'Ana López', '9991234567'),
  '23514', null, 'teléfono inválido se rechaza');

insert into f select * from public.submit_hold((select hold_id from h), (select hold_token from h), ' Ana López ', '+529991234567');
select matches((select folio from f), '^[A-HJ-NP-Z2-9]{6}$', 'folio de 6 caracteres legibles');

create temp table v as select * from public.get_folio((select public_token from f));
select is((select status::text from v), 'reserved', 'la reserva queda Apartada');
select is((select payment_status::text from v), 'pending', 'el pago queda Pendiente');
select is((select deposit_cents from v), 15000::bigint, 'anticipo fijo de Ceiba: $150');
select is((select player_first_name from v), 'Ana', 'el folio muestra solo el nombre de pila');
select ok((select deposit_due_at from v) <= now() + interval '12 hours', 'plazo de anticipo de 12 horas');
select is((select count(*) from public.get_folio(gen_random_uuid()))::int, 0, 'un enlace inventado no muestra nada');

-- Un segundo envío con la misma retención no crea otro folio.
select throws_ok(format('select * from public.submit_hold(%L, %L, %L, %L)', (select hold_id from h), (select hold_token from h), 'Ana', '+529991234567'),
  'P0001', 'hold_not_available', 'la retención ya no existe tras apartar');
reset role;

-- Retención vencida: no crea folio.
create temp table h2 as
  select * from public.create_hold('00000000-0000-4000-b000-000000000001', '2026-12-21 19:00-06', 90);
update public.bookings set hold_expires_at = now() - interval '1 second' where id = (select hold_id from h2);
grant all on h2 to anon, service_role;
set local role service_role; -- el servidor de la app, en nombre del jugador
select throws_ok(format('select * from public.submit_hold(%L, %L, %L, %L)', (select hold_id from h2), (select hold_token from h2), 'Luis', '+529991234568'),
  'P0001', 'hold_expired', 'una retención vencida no crea folio (P45)');
reset role;

-- Club con anticipo porcentual (Demo Norte, 30% de $400 = $120).
create temp table h3 as
  select * from public.create_hold('00000000-0000-4000-b000-000000000002', '2026-12-21 19:00-06', 90);
create temp table f3 as select * from public.submit_hold((select hold_id from h3), (select hold_token from h3), 'Eva', '+529991234569');
select is((select deposit_cents from public.get_folio((select public_token from f3))), 12000::bigint, 'anticipo porcentual: 30% de $400');

select * from finish();
rollback;
