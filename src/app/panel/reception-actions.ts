"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { normalizeMxPhone } from "@/lib/format";

// P66 · Reserva por teléfono o mostrador: mismo contador que la web (P45), con cancha elegida (P80).
export type ReceptionHold = { holdId: string; holdToken: string; courtLabel: string; priceCents: number; secondsLeft: number };
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  no_court_available: "Ese horario ya está ocupado en esta cancha. Elige otro espacio.",
  hold_expired: "Se acabó el tiempo y la cancha se liberó. Vuelve a elegir el horario; los datos siguen aquí.",
  hold_not_available: "La cancha ya no está apartada. Vuelve a elegir el horario; los datos siguen aquí.",
  hold_retry_used: "Se acabó el tiempo y la cancha se liberó. Vuelve a elegir el horario; los datos siguen aquí.",
  outside_opening_hours: "Ese horario está fuera del horario del club.",
  duration_not_allowed: "Esa duración no está permitida en el club.",
  start_in_past: "Ese horario ya pasó.",
  no_rate: "Ese horario no tiene tarifa.",
  not_club_staff: "Tu cuenta no tiene acceso a este club.",
};
const fail = (code?: string): { ok: false; error: string } => ({ ok: false, error: (code && MESSAGES[code]) || "Algo salió mal. Intenta de nuevo." });
const secondsUntil = (iso: string) => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
const uuid = z.string().uuid();

export async function receptionHold(input: { venueId: string; courtId: string; startsAt: string; duration: number }): Promise<Result<ReceptionHold>> {
  const p = z
    .object({ venueId: uuid, courtId: uuid, startsAt: z.string().datetime({ offset: true }), duration: z.number().int().min(15).max(240) })
    .safeParse(input);
  if (!p.success) return fail();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_hold", {
    p_venue_id: p.data.venueId,
    p_starts_at: p.data.startsAt,
    p_duration_minutes: p.data.duration,
    p_channel: "reception",
    p_court_id: p.data.courtId,
  });
  if (error || !data?.[0]) return fail(error?.message);
  const h = data[0];
  revalidatePath("/panel");
  return { ok: true, data: { holdId: h.hold_id, holdToken: h.hold_token, courtLabel: h.court_label, priceCents: h.price_cents, secondsLeft: secondsUntil(h.expires_at) } };
}

export async function receptionRetry(input: { holdId: string; holdToken: string }): Promise<Result<{ secondsLeft: number }>> {
  const p = z.object({ holdId: uuid, holdToken: uuid }).safeParse(input);
  if (!p.success) return fail();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("retry_hold", { p_hold_id: p.data.holdId, p_hold_token: p.data.holdToken });
  if (error || !data) return fail(error?.message);
  return { ok: true, data: { secondsLeft: secondsUntil(data) } };
}

/** Suelta una retención del club: la de esta ficha o una que quedó huérfana (web o mostrador). */
export async function receptionRelease(input: { holdId: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = z.object({ holdId: uuid }).safeParse(input);
  if (!p.success) return fail();
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_hold", { p_hold_id: p.data.holdId });
  revalidatePath("/panel");
  // Si ya se había liberado o terminado, el resultado para recepción es el mismo: la cancha ya no está retenida.
  if (error && error.message !== "hold_not_available") return fail(error.message);
  return { ok: true };
}

export async function receptionSubmit(input: { holdId: string; holdToken: string; name: string; phone: string }): Promise<Result<{ folio: string; publicToken: string; phone: string }>> {
  const p = z.object({ holdId: uuid, holdToken: uuid, name: z.string().trim().min(2).max(80), phone: z.string().max(20) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Escribe el nombre del jugador." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_hold", {
    p_hold_id: p.data.holdId,
    p_hold_token: p.data.holdToken,
    p_player_name: p.data.name,
    p_player_phone: phone,
  });
  if (error || !data?.[0]) return fail(error?.message);
  revalidatePath("/panel");
  return { ok: true, data: { folio: data[0].folio, publicToken: data[0].public_token, phone } };
}
