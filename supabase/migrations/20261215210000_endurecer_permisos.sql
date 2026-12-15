-- Auditoría previa al lanzamiento · permisos más finos.
--
-- 1. El propietario edita la marca de su club, pero no su plan, su dirección (slug), su zona horaria
--    ni si está activo: eso lo decide quien vende el servicio. Antes la política de UPDATE permitía
--    cualquier columna y un propietario podía subirse de plan desde el navegador.
-- 2. En la configuración del club, ninguna fila puede cambiar de club.
-- 3. Las funciones solo para el personal ya validaban la membresía por dentro; además se le quita
--    a anon el permiso de ejecutarlas.

revoke update on public.clubs from authenticated;
grant update (name, city, tagline, primary_color, accent_color, whatsapp_phone, logo_url) on public.clubs to authenticated;

revoke update on public.club_settings from authenticated;
grant update (hold_minutes_web, hold_minutes_reception, hold_retry_once, slot_granularity_minutes,
              allowed_durations_minutes, buffer_minutes, deposit_mode, deposit_fixed_cents, deposit_percent,
              deposit_deadline_hours, undo_seconds, transfer_instructions, whatsapp_templates,
              cancellation_policy, updated_at)
  on public.club_settings to authenticated;

revoke execute on function public.cancel_enrollment(uuid) from anon;
revoke execute on function public.set_entry_paid(uuid, boolean) from anon;
