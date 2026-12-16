-- Avisos de errores (para el equipo que mantiene el sistema, no para los clubes).
-- La app registra aquí cada error inesperado del servidor, sin datos personales, y avisa por el
-- canal configurado solo la primera vez que aparece cada error en una hora.
create table private.app_errors (
  fingerprint text primary key check (length(fingerprint) between 8 and 64),
  source text not null check (length(source) <= 60),
  path text check (length(path) <= 200),
  message text not null check (length(message) <= 400),
  digest text check (length(digest) <= 64),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  alerted_at timestamptz,
  count int not null default 1
);
alter table private.app_errors enable row level security; -- sin políticas: solo el servidor

-- Devuelve true si hay que avisar (primera vez o más de una hora desde el último aviso).
create or replace function public.log_app_error(p_fingerprint text, p_source text, p_path text, p_message text, p_digest text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_alert boolean;
begin
  insert into private.app_errors as e (fingerprint, source, path, message, digest)
  values (p_fingerprint, left(p_source, 60), left(p_path, 200), left(p_message, 400), left(p_digest, 64))
  on conflict (fingerprint) do update
     set last_at = now(), count = e.count + 1, path = excluded.path, digest = excluded.digest;
  update private.app_errors
     set alerted_at = now()
   where fingerprint = p_fingerprint and (alerted_at is null or alerted_at < now() - interval '1 hour')
  returning true into v_alert;
  delete from private.app_errors where last_at < now() - interval '90 days';
  return coalesce(v_alert, false);
end;
$$;
revoke execute on function public.log_app_error(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.log_app_error(text, text, text, text, text) to service_role;
