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
