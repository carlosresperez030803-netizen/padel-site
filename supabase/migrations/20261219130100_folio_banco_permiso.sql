-- Bloque 19 · El panel puede guardar los datos bancarios (la política RLS de club_settings sigue decidiendo quién).
grant update (bank_name, bank_holder, bank_clabe) on public.club_settings to authenticated;
