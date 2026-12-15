-- Portada general: directorio de clubes. Cada club decide si aparece (D-18: es configuración).
alter table public.clubs add column show_in_directory boolean not null default true;

-- Solo datos que ya son públicos en la página de cada club.
create function public.list_public_clubs()
returns table (slug text, name text, city text, primary_color text, courts int)
language sql stable security definer
set search_path = ''
as $$
  select c.slug, c.name, c.city, c.primary_color,
         (select count(*)::int from public.courts ct join public.venues v on v.id = ct.venue_id
           where v.club_id = c.id and v.is_active and ct.is_active)
  from public.clubs c
  where c.is_active and c.show_in_directory
  order by c.name;
$$;
revoke execute on function public.list_public_clubs() from public;
grant execute on function public.list_public_clubs() to anon, authenticated;
