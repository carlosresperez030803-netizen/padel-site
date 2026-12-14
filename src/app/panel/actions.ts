"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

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
  refresh();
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
  refresh();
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
  refresh();
  return { ok: true };
}
