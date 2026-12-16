-- Bloque 11 · Promociones de horario y por código (Club y Arena).
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email, aud, role) values
  ('93333333-3333-4333-8333-333333333333', 'owner-ceiba-promo@example.test', 'authenticated', 'authenticated'),
  ('94444444-4444-4444-8444-444444444444', 'owner-norte-promo@example.test', 'authenticated', 'authenticated');
insert into public.club_members (club_id, user_id, role) values
  ('00000000-0000-4000-a000-000000000001', '93333333-3333-4333-8333-333333333333', 'owner'),
  ('00000000-0000-4000-a000-000000000002', '94444444-4444-4444-8444-444444444444', 'owner');

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
-- Un martes dentro de dos semanas: 09:00 (promo de mañana) y 19:00 (sin promo).
create temp table nx as select ((now() at time zone 'America/Merida')::date + ((2 - extract(dow from now() at time zone 'America/Merida')::int + 7) % 7 + 7)) as d;
create temp table base as select
  private.slot_price('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '09:00') at time zone 'America/Merida', 90) as am,
  private.slot_price('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '19:00') at time zone 'America/Merida', 90) as pm;
create temp table ids (k text primary key, id uuid);
grant all on nx, base, ids to anon, service_role, authenticated;

-- Directa: no hay promociones.
select pg_temp.as_user('93333333-3333-4333-8333-333333333333');
select throws_ok($$select public.save_promotion('00000000-0000-4000-a000-000000000001', null, 'Mañanas', 'schedule', null, 20, null,
  array[1,2,3,4,5]::smallint[], '07:00', '12:00', null, null, null, false)$$, '42501', null, 'Directa no tiene promociones');
reset role;

update public.clubs set plan = 'club' where id = '00000000-0000-4000-a000-000000000001';
select pg_temp.as_user('93333333-3333-4333-8333-333333333333');
insert into ids values ('am', public.save_promotion('00000000-0000-4000-a000-000000000001', null, 'Mañanas', 'schedule', null, 20, null,
  array[1,2,3,4,5]::smallint[], '07:00', '12:00', null, null, null, false));
insert into ids values ('code', public.save_promotion('00000000-0000-4000-a000-000000000001', null, 'Amigos', 'code', 'amigos100', null, 10000,
  null, null, null, null, null, 2, true));
select is((select code from public.promotions where id = (select id from ids where k = 'code')), 'AMIGOS100', 'el código se guarda en mayúsculas');
select throws_ok($$select public.save_promotion('00000000-0000-4000-a000-000000000001', null, 'Otra', 'code', 'AMIGOS100', 10, null,
  null, null, null, null, null, null, false)$$, '23505', 'code_taken', 'no se repite un código en el club');
reset role;

select pg_temp.as_user('94444444-4444-4444-8444-444444444444');
select throws_ok(format($$select public.set_promotion_active(%L, false)$$, (select id from ids where k = 'am')), '42501', null,
  'el dueño de otro club no toca la promoción');
select is((select count(*) from public.promotions)::int, 0, 'ni la ve');
reset role;

-- La promoción de horario baja el precio solo en su franja.
select is(private.slot_price('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '09:00') at time zone 'America/Merida', 90),
  (select am - round(am * 0.2 / 100) * 100 from base)::bigint, '−20 % a las 9:00');
select is(private.slot_price('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '19:00') at time zone 'America/Merida', 90),
  (select pm from base), 'sin promo a las 19:00');
set local role anon;
select is((select count(*) from public.public_promotions('00000000-0000-4000-a000-000000000001'))::int, 1, 'la página pública ve la promo de horario (no los códigos)');
reset role;

-- Código: rebaja la renta, sirve una vez por celular y tiene tope de 2 usos.
create temp table h1 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '19:00') at time zone 'America/Merida', 90, 'web', null);
create temp table h2 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '19:00') at time zone 'America/Merida', 90, 'web', null);
create temp table h3 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', ((select d from nx) + time '19:00') at time zone 'America/Merida', 90, 'web', null);
create temp table h4 as select * from public.create_hold('00000000-0000-4000-b000-000000000001', ((select d + 1 from nx) + time '19:00') at time zone 'America/Merida', 90, 'web', null);
grant all on h1, h2, h3, h4 to service_role;

set local role anon;
select throws_ok($$select * from public.apply_promo_code((select hold_id from h1), (select hold_token from h1), 'AMIGOS100')$$, '42501', null,
  'el navegador no aplica códigos directo');
reset role;
set local role service_role;
select throws_ok($$select * from public.apply_promo_code((select hold_id from h1), (select hold_token from h1), 'NOEXISTE')$$, 'P0002', 'promo_not_found', 'código inexistente');
select is((select price_cents from public.apply_promo_code((select hold_id from h1), (select hold_token from h1), ' amigos100 ')),
  (select pm - 10000 from base)::bigint, 'el código baja $100 la renta');
select is((select price_cents from public.apply_promo_code((select hold_id from h1), (select hold_token from h1), '')),
  (select pm from base)::bigint, 'quitar el código regresa el precio');
select public.apply_promo_code((select hold_id from h1), (select hold_token from h1), 'AMIGOS100');
select public.submit_hold((select hold_id from h1), (select hold_token from h1), 'Uno', '+529990000001');
select public.apply_promo_code((select hold_id from h2), (select hold_token from h2), 'AMIGOS100');
select throws_ok($$select public.submit_hold((select hold_id from h2), (select hold_token from h2), 'Uno otra vez', '+529990000001')$$,
  'P0001', 'promo_already_used', 'una vez por celular, revisado al confirmar');
select public.submit_hold((select hold_id from h2), (select hold_token from h2), 'Dos', '+529990000002');
select throws_ok($$select * from public.apply_promo_code((select hold_id from h3), (select hold_token from h3), 'AMIGOS100')$$,
  'P0001', 'promo_sold_out', 'al llegar al tope ya no se aplica');
reset role;
select is((select deposit_cents from public.bookings where id = (select hold_id from h1)),
  private.deposit_for('00000000-0000-4000-a000-000000000001', (select pm - 10000 from base)::bigint), 'el anticipo se calcula sobre el precio rebajado');

select * from finish();
rollback;
