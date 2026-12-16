-- Aviso de privacidad por club (LFPDPPP 2025, art. 15). El responsable de los datos es el club;
-- la página se arma con estos datos para no escribir un aviso a mano por cliente (D-18).
alter table public.clubs
  add column legal_name text check (legal_name is null or length(btrim(legal_name)) between 2 and 160),
  add column privacy_email text check (privacy_email is null or privacy_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(privacy_email) <= 160);
grant update (legal_name, privacy_email) on public.clubs to authenticated;

create or replace function public.club_privacy(p_slug text)
returns table (name text, legal_name text, privacy_email text, whatsapp_phone text, address text, city text, plan public.plan_tier)
language sql stable security definer
set search_path = ''
as $$
  select c.name, c.legal_name, c.privacy_email, c.whatsapp_phone,
         (select v.address from public.venues v where v.club_id = c.id and v.is_active order by v.name limit 1),
         c.city, c.plan
    from public.clubs c where c.slug = p_slug and c.is_active;
$$;
grant execute on function public.club_privacy(text) to anon, authenticated;
