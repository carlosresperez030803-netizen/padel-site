"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { money, timeIn, utcOffsetOn } from "@/lib/format";
import { fillTemplate, paidNote, templateFor, waLink } from "@/lib/whatsapp";

type Result = { ok: true; paymentId: string } | { ok: false; error: string };

const MESSAGES: Record<string, string> = {
  booking_not_found: "No encontramos esa reserva.",
  booking_not_payable: "Esta reserva no admite pagos.",
  invalid_amount: "Revisa el importe.",
  payment_not_found: "No encontramos ese pago.",
  already_reversed: "Ese pago ya se deshizo o corrigió.",
  reason_required: "Escribe el motivo de la corrección.",
  not_reversible: "Ese movimiento no se puede corregir.",
  owner_authorization_required: "El corte de ese día ya se cerró: la corrección la hace el propietario.",
  club_not_found: "No tienes acceso a este club.",
  future_day: "Solo se cierra el corte de hoy o de días anteriores.",
  day_already_closed: "El corte de este día ya está cerrado.",
  declared_required: "Escribe lo contado en efectivo y en terminal (puede ser 0).",
  difference_note_required: "Explica cada diferencia antes de cerrar.",
  court_not_found: "No encontramos esa cancha.",
  invalid_range: "Revisa las horas del bloqueo.",
  court_has_bookings: "Hay reservas en ese horario. Para cerrar por lluvia, marca «Desplazar reservas».",
  block_not_found: "Ese bloqueo ya no existe.",
  not_displaced: "Esa reserva ya no está desplazada.",
  court_still_blocked: "La cancha sigue cerrada: reábrela primero.",
  not_cancellable: "Esta reserva ya no se puede cancelar.",
  not_changeable: "Esta reserva ya no se puede mover.",
  no_court_available: "Esa cancha ya está ocupada a esa hora. Elige otra hora o cancha.",
  start_in_past: "Esa hora ya pasó.",
  same_time: "Es la misma hora y cancha que ya tiene.",
  outside_opening_hours: "Esa hora está fuera del horario del club.",
  no_rate: "Esa hora no tiene tarifa.",
};
const fail = (code?: string): Result => ({ ok: false, error: (code && MESSAGES[code]) || "Algo salió mal. Intenta de nuevo." });

// P59: un toque documenta un cobro externo. La clave evita doble registro.
export async function markPayment(input: { bookingId: string; amountCents: number; method: string; key: string }): Promise<Result> {
  const p = z
    .object({
      bookingId: z.string().uuid(),
      amountCents: z.number().int().positive().max(10_000_000),
      method: z.enum(["transfer", "cash", "card"]),
      key: z.string().uuid(),
    })
    .safeParse(input);
  if (!p.success) return fail("invalid_amount");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_payment", {
    p_booking_id: p.data.bookingId,
    p_amount_cents: p.data.amountCents,
    p_method: p.data.method,
    p_idempotency_key: p.data.key,
  });
  if (error || !data) return fail(error?.message);
  revalidatePath("/panel");
  return { ok: true, paymentId: data };
}

// P72: Deshacer (sin motivo, segundos después) o Corregir (con motivo).
export async function reversePayment(input: { paymentId: string; reason?: string }): Promise<Result> {
  const p = z
    .object({ paymentId: z.string().uuid(), reason: z.string().trim().min(3).max(300).optional() })
    .safeParse(input);
  if (!p.success) return fail("reason_required");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reverse_payment", {
    p_payment_id: p.data.paymentId,
    p_reason: p.data.reason,
  });
  if (error || !data) return fail(error?.message);
  revalidatePath("/panel");
  return { ok: true, paymentId: data };
}

// P58: cierre del corte. Efectivo y terminal se cuentan; transferencia vacía = «Pendiente de verificar».
const cents = z.number().int().min(0).max(100_000_000);
const note = z.string().trim().max(300).optional();
export async function closeCashDay(input: {
  clubId: string;
  date: string;
  declared: { cash: number; card: number; transfer: number | null };
  notes: { cash?: string; card?: string; transfer?: string };
  note?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = z
    .object({
      clubId: z.string().uuid(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      declared: z.object({ cash: cents, card: cents, transfer: cents.nullable() }),
      notes: z.object({ cash: note, card: note, transfer: note }),
      note: z.string().trim().max(500).optional(),
    })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Revisa los importes y las notas." };

  const notes = Object.fromEntries(Object.entries(p.data.notes).filter(([, v]) => v && v.length >= 3));
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_cash_day", {
    p_club_id: p.data.clubId,
    p_date: p.data.date,
    p_declared: p.data.declared,
    p_notes: notes,
    p_note: p.data.note && p.data.note.length >= 3 ? p.data.note : undefined,
  });
  if (error) return fail(error.message) as { ok: false; error: string };
  revalidatePath("/panel");
  return { ok: true };
}

type Simple = { ok: true } | { ok: false; error: string };
const done = async (p: PromiseLike<{ error: { message: string } | null }>): Promise<Simple> => {
  const { error } = await p;
  if (error) return fail(error.message) as Simple;
  revalidatePath("/panel");
  return { ok: true };
};
const uuid = z.string().uuid();
const reason = z.string().trim().min(3).max(300);

// P14 / P60: bloquear una cancha. Con displace, las reservas pasan a «Desplazada».
export async function blockCourt(input: { courtId: string; startsAt: string; endsAt: string; reason: string; displace: boolean }): Promise<Simple> {
  const p = z
    .object({ courtId: uuid, startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }), reason, displace: z.boolean() })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Revisa la cancha, las horas y el motivo." };
  const supabase = await createClient();
  return done(supabase.rpc("block_court", {
    p_court_id: p.data.courtId, p_starts_at: p.data.startsAt, p_ends_at: p.data.endsAt, p_reason: p.data.reason, p_displace: p.data.displace,
  }));
}

// P78: reabrir es manual; las desplazadas se confirman una por una.
export async function unblockCourt(input: { blockId: string }): Promise<Simple> {
  const p = z.object({ blockId: uuid }).safeParse(input);
  if (!p.success) return fail("block_not_found") as Simple;
  const supabase = await createClient();
  return done(supabase.rpc("unblock_court", { p_block_id: p.data.blockId }));
}

export async function restoreBooking(input: { bookingId: string }): Promise<Simple> {
  const p = z.object({ bookingId: uuid }).safeParse(input);
  if (!p.success) return fail("booking_not_found") as Simple;
  const supabase = await createClient();
  return done(supabase.rpc("restore_booking", { p_booking_id: p.data.bookingId }));
}

// Cancela y devuelve el borrador de WhatsApp para avisar al jugador (lo envía recepción a mano, D-14).
export async function cancelBooking(input: { bookingId: string; reason: string }): Promise<Simple & { notice?: string | null; name?: string }> {
  const p = z.object({ bookingId: uuid, reason }).safeParse(input);
  if (!p.success) return fail("reason_required") as Simple;
  const supabase = await createClient();
  const r = await done(supabase.rpc("cancel_booking", { p_booking_id: p.data.bookingId, p_reason: p.data.reason }));
  if (!r.ok) return r;
  const { data: b, error: readError } = await supabase.from("bookings")
    .select("club_id, folio, starts_at, player_name, player_phone")
    .eq("id", p.data.bookingId).maybeSingle();
  if (readError) console.error("cancelBooking: no se pudo leer la reserva", readError.message);
  if (!b?.player_phone) return { ok: true, notice: null, name: b?.player_name ?? undefined };
  const [{ data: pays }, { data: settings }, { data: club }] = await Promise.all([
    supabase.from("payments").select("amount_cents").eq("booking_id", p.data.bookingId),
    supabase.from("club_settings").select("whatsapp_templates").eq("club_id", b.club_id).maybeSingle(),
    supabase.from("clubs").select("name, timezone").eq("id", b.club_id).single(),
  ]);
  if (!club) return { ok: true, notice: null, name: b.player_name ?? undefined };
  const paid = (pays ?? []).reduce((t, x) => t + x.amount_cents, 0);
  const text = fillTemplate(templateFor("cancelada", settings?.whatsapp_templates), {
    nombre: b.player_name?.split(" ")[0] ?? "",
    club: club.name,
    fecha: new Intl.DateTimeFormat("es-MX", { timeZone: club.timezone, weekday: "long", day: "numeric", month: "long" }).format(new Date(b.starts_at)).replace(",", ""),
    hora: timeIn(b.starts_at, club.timezone),
    folio: b.folio ?? "",
    motivo: p.data.reason.charAt(0).toLowerCase() + p.data.reason.slice(1),
    pago: paidNote(paid, money),
  });
  return { ok: true, notice: waLink(b.player_phone, text), name: b.player_name ?? undefined };
}

// P81: recepción envió el borrador y lo deja anotado.
export async function markContacted(input: { bookingId: string }): Promise<Simple> {
  const p = z.object({ bookingId: uuid }).safeParse(input);
  if (!p.success) return fail("booking_not_found") as Simple;
  const supabase = await createClient();
  return done(supabase.rpc("mark_contacted", { p_booking_id: p.data.bookingId }));
}

// El club mueve una reserva de hora o cancha (sin las ventanas del jugador). El precio sigue la tarifa del nuevo horario.
export async function moveBooking(input: { bookingId: string; courtId: string; date: string; time: string; timeZone: string }): Promise<Simple> {
  const p = z.object({
    bookingId: uuid, courtId: uuid, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), timeZone: z.string().max(60),
  }).safeParse(input);
  if (!p.success) return fail() as Simple;
  const startsAt = new Date(`${p.data.date}T${p.data.time}:00${utcOffsetOn(p.data.date, p.data.timeZone)}`);
  if (Number.isNaN(startsAt.getTime())) return fail() as Simple;
  const supabase = await createClient();
  return done(supabase.rpc("staff_move_booking", { p_booking_id: p.data.bookingId, p_court_id: p.data.courtId, p_new_start: startsAt.toISOString() }));
}
