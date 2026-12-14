"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createPublicClient } from "@/lib/supabase/public";
import { normalizeMxPhone } from "@/lib/format";

// Pendiente para la auditoría: limitar por IP cuántas retenciones web se crean por minuto.

export type Slot = { startsAt: string; freeCourts: number; priceCents: number | null; depositCents: number | null };
export type Hold = {
  holdId: string;
  holdToken: string;
  courtLabel: string;
  priceCents: number;
  secondsLeft: number;
};
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  no_court_available: "Esa hora se acaba de ocupar. Elige otra.",
  hold_expired: "Se acabó el tiempo y la cancha se liberó. Elige otra hora; tus datos siguen aquí.",
  hold_not_available: "La cancha ya no está apartada para ti. Elige otra hora; tus datos siguen aquí.",
  hold_retry_used: "Se acabó el tiempo y la cancha se liberó. Elige otra hora; tus datos siguen aquí.",
  hold_still_active: "Todavía tienes tiempo para terminar.",
  outside_opening_hours: "Esa hora está fuera del horario del club.",
  duration_not_allowed: "Esa duración no está disponible.",
  start_in_past: "Esa hora ya pasó.",
  no_rate: "Esa hora no tiene tarifa. Elige otra.",
};
const GENERIC = "Algo salió mal. Intenta de nuevo.";

function fail(code: string | undefined): { ok: false; error: string } {
  return { ok: false, error: (code && MESSAGES[code]) || GENERIC };
}

function secondsUntil(iso: string) {
  return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
}

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const duration = z.number().int().min(15).max(240);

export async function getSlots(input: { venueId: string; date: string; duration: number }): Promise<Result<Slot[]>> {
  const p = z.object({ venueId: uuid, date: isoDate, duration }).safeParse(input);
  if (!p.success) return fail(undefined);

  const { data, error } = await createPublicClient().rpc("available_slots", {
    p_venue_id: p.data.venueId,
    p_date: p.data.date,
    p_duration_minutes: p.data.duration,
  });
  if (error) return fail(error.message);
  return {
    ok: true,
    data: data.map((s) => ({ startsAt: s.starts_at, freeCourts: s.free_courts, priceCents: s.price_cents, depositCents: s.deposit_cents })),
  };
}

export async function holdCourt(input: { venueId: string; startsAt: string; duration: number }): Promise<Result<Hold>> {
  const p = z.object({ venueId: uuid, startsAt: z.string().datetime({ offset: true }), duration }).safeParse(input);
  if (!p.success) return fail(undefined);

  const { data, error } = await createPublicClient().rpc("create_hold", {
    p_venue_id: p.data.venueId,
    p_starts_at: p.data.startsAt,
    p_duration_minutes: p.data.duration,
  });
  if (error || !data?.[0]) return fail(error?.message);
  const h = data[0];
  return {
    ok: true,
    data: {
      holdId: h.hold_id,
      holdToken: h.hold_token,
      courtLabel: h.court_label,
      priceCents: h.price_cents,
      secondsLeft: secondsUntil(h.expires_at),
    },
  };
}

export async function retryHold(input: { holdId: string; holdToken: string }): Promise<Result<{ secondsLeft: number }>> {
  const p = z.object({ holdId: uuid, holdToken: uuid }).safeParse(input);
  if (!p.success) return fail(undefined);

  const { data, error } = await createPublicClient().rpc("retry_hold", {
    p_hold_id: p.data.holdId,
    p_hold_token: p.data.holdToken,
  });
  if (error || !data) return fail(error?.message);
  return { ok: true, data: { secondsLeft: secondsUntil(data) } };
}

export async function releaseHold(input: { holdId: string; holdToken: string }): Promise<void> {
  const p = z.object({ holdId: uuid, holdToken: uuid }).safeParse(input);
  if (!p.success) return;
  await createPublicClient().rpc("release_hold", { p_hold_id: p.data.holdId, p_hold_token: p.data.holdToken });
}

export async function submitBooking(input: {
  holdId: string;
  holdToken: string;
  name: string;
  phone: string;
  acceptedPolicy: boolean;
}): Promise<{ ok: false; error: string }> {
  const p = z
    .object({
      holdId: uuid,
      holdToken: uuid,
      name: z.string().trim().min(2).max(80),
      phone: z.string().max(20),
      acceptedPolicy: z.literal(true),
    })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Revisa tu nombre y acepta las condiciones." };

  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };

  const { data, error } = await createPublicClient().rpc("submit_hold", {
    p_hold_id: p.data.holdId,
    p_hold_token: p.data.holdToken,
    p_player_name: p.data.name,
    p_player_phone: phone,
  });
  if (error || !data?.[0]) return fail(error?.message);

  redirect(`/f/${data[0].public_token}`);
}
