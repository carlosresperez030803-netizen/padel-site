-- Portada general: directorio de clubes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

set local role anon;
select is((select count(*) from public.list_public_clubs())::int, 2, 'los clubes activos aparecen en el directorio');
select is((select courts from public.list_public_clubs() where slug = 'ceiba-padel'), 4, 'cuenta las canchas activas');
reset role;

update public.clubs set show_in_directory = false where slug = 'club-demo-norte';
set local role anon;
select is((select count(*) from public.list_public_clubs())::int, 1, 'un club puede ocultarse del directorio');
select is((select count(*) from public.get_public_club('club-demo-norte'))::int, 1, 'oculto del directorio, su enlace sigue funcionando');

select * from finish();
rollback;
