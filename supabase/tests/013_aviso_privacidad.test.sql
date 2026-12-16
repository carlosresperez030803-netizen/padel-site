-- Bloque 13 · Datos del aviso de privacidad.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
update public.clubs set legal_name = 'Club Prueba S.A. de C.V.', privacy_email = 'privacidad@example.test' where id = '00000000-0000-4000-a000-000000000001';
set local role anon;
select is((select legal_name from public.club_privacy((select slug from public.clubs where id = '00000000-0000-4000-a000-000000000001'))), 'Club Prueba S.A. de C.V.', 'el aviso es público');
select throws_ok($$update public.clubs set legal_name = 'X S.A.' where id = '00000000-0000-4000-a000-000000000001'$$, '42501', null, 'anon no lo cambia');
reset role;
select throws_ok($$update public.clubs set privacy_email = 'no-es-correo' where id = '00000000-0000-4000-a000-000000000001'$$, '23514', null, 'el correo se valida');
select * from finish();
rollback;
