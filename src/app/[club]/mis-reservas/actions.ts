"use server";

import { refresh } from "next/cache";
import { siteShowsClub } from "@/lib/site-clubs";
import { z } from "zod";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import { allow, RATE_MESSAGE } from "@/lib/rate-limit";
import { clearPlayer, getPlayer, setPlayer } from "@/lib/player-session";
import { normalizeMxPhone } from "@/lib/format";

const slugRe = /^[a-z0-9-]{1,60}$/;

async function clubOf(slug: string) {
  if (!slugRe.test(slug) || !siteShowsClub(slug)) return null;
  const { data } = await createPublicClient().rpc("get_public_club", { p_slug: slug });
  const c = data?.[0];
  return c && c.plan !== "directa" ? c : null;
}

export type LoginState = { ok: boolean; error?: string; folio?: string; phone?: string } | null;

/** Entrar con un folio propio y el celular con que se reservó. */
export async function playerLogin(prev: LoginState, f: FormData): Promise<LoginState> {
  // React limpia el formulario al enviar: devolvemos lo escrito para no hacerlo teclear otra vez.
  const typed = { folio: String(f.get("folio") ?? "").slice(0, 12), phone: String(f.get("phone") ?? "").slice(0, 20) };
  const r = await login(f);
  return r.ok ? r : { ...r, ...typed };
}

async function login(f: FormData): Promise<{ ok: boolean; error?: string }> {
  const p = z.object({ slug: z.string(), folio: z.string().trim().min(4).max(12), phone: z.string().max(20) })
    .safeParse({ slug: f.get("slug"), folio: f.get("folio"), phone: f.get("phone") });
  if (!p.success) return { ok: false, error: "Escribe tu folio y tu celular." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };
  if (!(await allow("player"))) return { ok: false, error: RATE_MESSAGE };
  const club = await clubOf(p.data.slug);
  if (!club) return { ok: false, error: "Este club no tiene «Mis reservas»." };
  const { data } = await createServiceClient().rpc("verify_player", { p_club_id: club.club_id, p_folio: p.data.folio, p_phone: phone });
  if (data !== true) return { ok: false, error: "No encontramos ese folio con ese celular. Revisa los dos." };
  await setPlayer(p.data.slug, { clubId: club.club_id, phone });
  refresh();
  return { ok: true };
}

export async function playerLogout(slug: string) {
  if (!slugRe.test(slug)) return;
  await clearPlayer(slug);
  refresh();
}

const RESCHEDULE_ERR: Record<string, string> = {
  no_court_available: "Esa hora ya no tiene cancha libre. Elige otra.",
  change_window_closed: "Ya pasó el plazo para cambiar esta reserva. Escribe al club.",
  change_limit_reached: "Ya usaste tu cambio de horario. Escribe al club.",
  ask_the_club: "Esta reserva se cambia directamente con el club.",
  not_changeable: "Esta reserva ya no se puede cambiar.",
  outside_opening_hours: "A esa hora el club está cerrado.",
  start_in_past: "Esa hora ya pasó.",
  same_time: "Elige una hora distinta a la actual.",
  no_rate: "Esa hora no tiene tarifa. Elige otra.",
};

export async function rescheduleBooking(input: { slug: string; bookingId: string; startsAt: string }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const p = z.object({ slug: z.string(), bookingId: z.string().uuid(), startsAt: z.string().datetime({ offset: true }) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Elige una hora." };
  const club = await clubOf(p.data.slug);
  if (!club) return { ok: false, error: "Este club no tiene «Mis reservas»." };
  const player = await getPlayer(p.data.slug, club.club_id);
  if (!player) return { ok: false, error: "Tu sesión venció. Vuelve a entrar con tu folio." };
  if (!(await allow("move"))) return { ok: false, error: RATE_MESSAGE };
  const { data, error } = await createServiceClient().rpc("player_reschedule", {
    p_club_id: club.club_id, p_phone: player.phone, p_booking_id: p.data.bookingId, p_new_start: p.data.startsAt,
  });
  if (error || !data?.[0]) return { ok: false, error: (error && RESCHEDULE_ERR[error.message]) || "No se pudo cambiar. Intenta de nuevo." };
  refresh();
  return { ok: true, message: `Listo: cancha ${data[0].court_label}. Tu folio ${data[0].folio} sigue igual.` };
}
