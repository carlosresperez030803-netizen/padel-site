-- Bloque 14 · Registro de errores de la app.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);
set local role service_role;
select ok(public.log_app_error('abcdef0123456789', 'prueba', '/x', 'falló algo', null), 'el primer error avisa');
select ok(not public.log_app_error('abcdef0123456789', 'prueba', '/x', 'falló algo', null), 'el mismo error en la hora no vuelve a avisar');
reset role;
select is((select count from private.app_errors where fingerprint = 'abcdef0123456789'), 2, 'cuenta las repeticiones');
set local role anon;
select throws_ok($$select public.log_app_error('abcdef0123456789', 'x', null, 'x', null)$$, '42501', null, 'el navegador no escribe errores');
reset role;
select * from finish();
rollback;
