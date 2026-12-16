"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { reportError } from "@/lib/alerts";
import { z } from "zod";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import { allow, RATE_MESSAGE } from "@/lib/rate-limit";
import { normalizeMxPhone } from "@/lib/format";

// Lecturas (horarios, folio) usan la llave pública. Apartar, inscribirse y registrar pareja pasan por el
// cliente del servidor después de contar las peticiones del visitante (auditoría: límite y bots).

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

/** Error que la base no explicó: se registra y se avisa, y el jugador ve el mensaje genérico. */
function unexpected(where: string, error: { message?: string; code?: string } | null | undefined): string {
  const message = error?.message ? `${error.code ?? ""} ${error.message}`.trim() : "sin datos de la base";
  after(() => reportError({ source: `acción ${where}`, message }));
  return GENERIC;
}

function fail(code: string | undefined, where = "reserva"): { ok: false; error: string } {
  return { ok: false, error: (code && MESSAGES[code]) || (code ? unexpected(where, { message: code }) : GENERIC) };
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

  if (!(await allow("hold"))) return { ok: false, error: RATE_MESSAGE };

  const { data, error } = await createServiceClient().rpc("create_hold", {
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

  const { data, error } = await createServiceClient().rpc("retry_hold", {
    p_hold_id: p.data.holdId,
    p_hold_token: p.data.holdToken,
  });
  if (error || !data) return fail(error?.message);
  return { ok: true, data: { secondsLeft: secondsUntil(data) } };
}

export async function releaseHold(input: { holdId: string; holdToken: string }): Promise<void> {
  const p = z.object({ holdId: uuid, holdToken: uuid }).safeParse(input);
  if (!p.success) return;
  await createServiceClient().rpc("release_hold", { p_hold_id: p.data.holdId, p_hold_token: p.data.holdToken });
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

  if (!(await allow("submit"))) return { ok: false, error: RATE_MESSAGE };

  const { data, error } = await createServiceClient().rpc("submit_hold", {
    p_hold_id: p.data.holdId,
    p_hold_token: p.data.holdToken,
    p_player_name: p.data.name,
    p_player_phone: phone,
  });
  if (error || !data?.[0]) return fail(error?.message);

  redirect(`/f/${data[0].public_token}`);
}

// ─── Club y Arena (anexo B) ─────────────────────────────────────────────────

export type CourtSlot = { startsAt: string; courtId: string; isFree: boolean; priceCents: number | null };
export type EquipmentOffer = { itemId: string; name: string; priceCents: number; free: number };

export async function getCourtSlots(input: { venueId: string; date: string; duration: number }): Promise<Result<CourtSlot[]>> {
  const p = z.object({ venueId: uuid, date: isoDate, duration }).safeParse(input);
  if (!p.success) return fail(undefined);
  const { data, error } = await createPublicClient().rpc("court_availability", {
    p_venue_id: p.data.venueId,
    p_date: p.data.date,
    p_duration_minutes: p.data.duration,
  });
  if (error) return fail(error.message);
  return { ok: true, data: data.map((s) => ({ startsAt: s.starts_at, courtId: s.court_id, isFree: s.is_free, priceCents: s.price_cents })) };
}

export async function holdChosenCourt(input: { venueId: string; courtId: string; startsAt: string; duration: number }): Promise<Result<Hold>> {
  const p = z.object({ venueId: uuid, courtId: uuid, startsAt: z.string().datetime({ offset: true }), duration }).safeParse(input);
  if (!p.success) return fail(undefined);
  if (!(await allow("hold"))) return { ok: false, error: RATE_MESSAGE };
  const { data, error } = await createServiceClient().rpc("create_hold", {
    p_venue_id: p.data.venueId,
    p_starts_at: p.data.startsAt,
    p_duration_minutes: p.data.duration,
    p_channel: "web",
    p_court_id: p.data.courtId,
  });
  if (error || !data?.[0]) return fail(error?.message);
  const h = data[0];
  return { ok: true, data: { holdId: h.hold_id, holdToken: h.hold_token, courtLabel: h.court_label, priceCents: h.price_cents, secondsLeft: secondsUntil(h.expires_at) } };
}

export async function getHoldEquipment(input: { holdId: string; holdToken: string }): Promise<Result<EquipmentOffer[]>> {
  const p = z.object({ holdId: uuid, holdToken: uuid }).safeParse(input);
  if (!p.success) return fail(undefined);
  const { data, error } = await createServiceClient().rpc("hold_equipment", { p_hold_id: p.data.holdId, p_hold_token: p.data.holdToken });
  if (error) return fail(error.message);
  return { ok: true, data: data.map((e) => ({ itemId: e.item_id, name: e.name, priceCents: e.price_cents, free: e.free })) };
}

const EXTRA_MESSAGES: Record<string, string> = {
  equipment_unavailable: "Ya no quedan suficientes piezas de ese equipo para tu horario. Ajusta la cantidad.",
  class_full: "Esa clase ya se llenó. Elige otra fecha.",
  already_enrolled: "Ya tienes un lugar en esa clase con este WhatsApp.",
  session_not_available: "Esa sesión ya no está disponible.",
  category_full: "Esa categoría ya está llena.",
  registration_closed: "Las inscripciones de este torneo ya cerraron.",
  promo_not_found: "Ese código no existe. Revísalo.",
  promo_not_valid_for_date: "Ese código no aplica para la fecha que elegiste.",
  promo_sold_out: "Ese código ya se agotó.",
  promo_already_used: "Ya usaste ese código con este WhatsApp.",
  feature_not_in_plan: "Este club no maneja códigos de promoción.",
};

export async function submitBookingWithEquipment(input: {
  holdId: string;
  holdToken: string;
  name: string;
  phone: string;
  acceptedPolicy: boolean;
  items: { itemId: string; quantity: number }[];
}): Promise<{ ok: false; error: string }> {
  const p = z
    .object({
      holdId: uuid,
      holdToken: uuid,
      name: z.string().trim().min(2).max(80),
      phone: z.string().max(20),
      acceptedPolicy: z.literal(true),
      items: z.array(z.object({ itemId: uuid, quantity: z.number().int().min(1).max(8) })).max(10),
    })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Revisa tu nombre y acepta las condiciones." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };

  if (!(await allow("submit"))) return { ok: false, error: RATE_MESSAGE };

  const { data, error } = await createServiceClient().rpc("submit_hold_with_equipment", {
    p_hold_id: p.data.holdId,
    p_hold_token: p.data.holdToken,
    p_player_name: p.data.name,
    p_player_phone: phone,
    p_items: p.data.items.map((i) => ({ item_id: i.itemId, quantity: i.quantity })),
  });
  if (error || !data?.[0]) return { ok: false, error: (error && (EXTRA_MESSAGES[error.message] ?? MESSAGES[error.message])) || unexpected("jugador", error) };
  redirect(`/f/${data[0].public_token}`);
}

export async function enrollInClass(input: { classId: string; date: string; name: string; phone: string }): Promise<Result<{ code: string }>> {
  const p = z.object({ classId: uuid, date: isoDate, name: z.string().trim().min(2).max(80), phone: z.string().max(20) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Escribe tu nombre." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };
  if (!(await allow("enroll"))) return { ok: false, error: RATE_MESSAGE };
  const { data, error } = await createServiceClient().rpc("enroll_class", {
    p_class_id: p.data.classId, p_session_date: p.data.date, p_player_name: p.data.name, p_player_phone: phone,
  });
  if (error || !data) return { ok: false, error: (error && EXTRA_MESSAGES[error.message]) || unexpected("jugador", error) };
  return { ok: true, data: { code: data } };
}

export async function registerPair(input: { categoryId: string; player1: string; player2: string; phone: string }): Promise<Result<{ code: string }>> {
  const p = z
    .object({ categoryId: uuid, player1: z.string().trim().min(2).max(80), player2: z.string().trim().min(2).max(80), phone: z.string().max(20) })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Escribe el nombre de los dos jugadores." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };
  if (!(await allow("pair"))) return { ok: false, error: RATE_MESSAGE };
  const { data, error } = await createServiceClient().rpc("register_pair", {
    p_category_id: p.data.categoryId, p_player1: p.data.player1, p_player2: p.data.player2, p_contact_phone: phone,
  });
  if (error || !data) return { ok: false, error: (error && EXTRA_MESSAGES[error.message]) || unexpected("jugador", error) };
  return { ok: true, data: { code: data } };
}

const FIXED_MESSAGES: Record<string, string> = {
  outside_opening_hours: "A esa hora el club está cerrado. Elige otra.",
  duration_not_allowed: "Esa duración no está disponible.",
  start_not_on_grid: "Elige una hora en punto o y media.",
  no_rate: "Ese horario no tiene tarifa. Elige otro.",
  too_many_requests: "Ya tienes dos solicitudes pendientes. Espera a que el club te responda.",
  feature_not_in_plan: "Este club no recibe turnos fijos en línea.",
};

/** P49 · El jugador pide un turno fijo; no ocupa cancha hasta que recepción lo aprueba. */
export async function requestFixedSlot(input: {
  venueId: string; weekday: number; time: string; duration: number; name: string; phone: string; note?: string;
}): Promise<Result<{ code: string; priceCents: number }>> {
  const p = z.object({
    venueId: uuid, weekday: z.number().int().min(0).max(6), time: z.string().regex(/^\d{2}:\d{2}$/), duration,
    name: z.string().trim().min(2).max(80), phone: z.string().max(20), note: z.string().trim().max(300).optional(),
  }).safeParse(input);
  if (!p.success) return { ok: false, error: "Revisa día, hora y tu nombre." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, error: "Escribe un celular de 10 dígitos." };
  if (!(await allow("fixed"))) return { ok: false, error: RATE_MESSAGE };
  const { data, error } = await createServiceClient().rpc("request_fixed_slot", {
    p_venue_id: p.data.venueId, p_weekday: p.data.weekday, p_starts_at: p.data.time, p_duration_minutes: p.data.duration,
    p_player_name: p.data.name, p_player_phone: phone, p_note: p.data.note || undefined,
  });
  if (error || !data?.[0]) return { ok: false, error: (error && FIXED_MESSAGES[error.message]) || unexpected("jugador", error) };
  return { ok: true, data: { code: data[0].code, priceCents: data[0].price_cents } };
}

export type PromoApplied = { name: string | null; discountCents: number; priceCents: number; depositCents: number };

/** Aplica (o quita, con código vacío) un código de promoción al apartado. */
export async function applyPromoCode(input: { holdId: string; holdToken: string; code: string }): Promise<Result<PromoApplied>> {
  const p = z.object({ holdId: uuid, holdToken: uuid, code: z.string().trim().max(20).regex(/^[A-Za-z0-9]*$/) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Escribe el código tal como te lo dieron: solo letras y números." };
  if (!(await allow("promo"))) return { ok: false, error: RATE_MESSAGE };
  const { data, error } = await createServiceClient().rpc("apply_promo_code", {
    p_hold_id: p.data.holdId, p_hold_token: p.data.holdToken, p_code: p.data.code,
  });
  if (error || !data?.[0]) return { ok: false, error: (error && (EXTRA_MESSAGES[error.message] ?? MESSAGES[error.message])) || unexpected("jugador", error) };
  const r = data[0];
  return { ok: true, data: { name: r.name, discountCents: r.discount_cents, priceCents: r.price_cents, depositCents: r.deposit_cents } };
}
