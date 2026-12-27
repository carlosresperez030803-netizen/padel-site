-- Auditoría: delete_tournament quedó ejecutable por anon (el permiso por defecto de Supabase
-- a anon no se quita con «revoke ... from public»). La función ya exige ser propietario,
-- así que no había riesgo real, pero solo el personal con sesión debe poder llamarla.
revoke execute on function public.delete_tournament(uuid) from anon;
