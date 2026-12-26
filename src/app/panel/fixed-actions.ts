"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import { normalizeMxPhone } from "@/lib/format";

// Turnos fijos (P14, P49). Las funciones SQL verifican que el turno y la cancha sean del club.

export type FixedResult = { ok: boolean; message: string; conflicts?: string[]; court?: string | null };

const ERR: Record<string, string> = {
  outside_opening_hours: "A esa hora el club está cerrado.",
  duration_not_allowed: "Esa duración no está permitida en Configuración.",
  start_not_on_grid: "La hora debe caer en los intervalos del club (por ejemplo, :00 o :30).",
  no_rate: "Ese horario no tiene tarifa. Agrégala en Configuración.",
  court_not_found: "Esa cancha no existe o está inactiva.",
  already_decided: "Esa solicitud ya se atendió.",
};
const msg = (e: { message?: string } | null) => (e?.message && ERR[e.message]) || "No se pudo guardar. Revisa los datos.";

export async function createFixedSlot(_: FixedResult | null, f: FormData): Promise<FixedResult> {
  await requireStaff();
  const p = z.object({
    courtId: z.string().uuid(), weekday: z.coerce.number().int().min(0).max(6), time: z.string().regex(/^\d{2}:\d{2}$/),
    minutes: z.coerce.number().int().min(30).max(240), name: z.string().trim().min(2).max(80), phone: z.string().max(20),
    note: z.string().trim().max(300).optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  }).safeParse(Object.fromEntries(f));
  if (!p.success) return { ok: false, message: "Revisa cancha, día, hora y nombre." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, message: "Escribe un celular de 10 dígitos." };
  const { data, error } = await (await createClient()).rpc("create_fixed_slot", {
    p_court_id: p.data.courtId, p_weekday: p.data.weekday, p_starts_at: p.data.time, p_duration_minutes: p.data.minutes,
    p_player_name: p.data.name, p_player_phone: phone, p_note: p.data.note || undefined, p_starts_on: p.data.from || undefined,
  });
  if (error || !data?.[0]) return { ok: false, message: msg(error) };
  revalidatePath("/panel");
  const conflicts = data[0].conflicts ?? [];
  return { ok: true, message: conflicts.length ? `Turno guardado. ${conflicts.length} fecha(s) chocan con otra reserva y quedaron fuera.` : "Turno guardado para las próximas 8 semanas.", conflicts };
}

export async function decideFixedSlot(input: { id: string; approve: boolean; courtId?: string | null; reason?: string }): Promise<FixedResult> {
  const p = z.object({ id: z.string().uuid(), approve: z.boolean(), courtId: z.string().uuid().nullish(), reason: z.string().trim().max(300).optional() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Datos inválidos." };
  await requireStaff();
  const { data, error } = await (await createClient()).rpc("decide_fixed_slot", {
    p_id: p.data.id, p_approve: p.data.approve, p_court_id: p.data.courtId ?? undefined, p_reason: p.data.reason || undefined,
  });
  if (error || !data?.[0]) return { ok: false, message: msg(error) };
  // Sin refrescar aquí: la tarjeta se queda para enviar el WhatsApp; el panel se actualiza al cerrarla.
  const conflicts = data[0].conflicts ?? [];
  return { ok: true, message: p.data.approve ? `Aprobado en la cancha ${data[0].court_label}.` : "Solicitud rechazada.", conflicts, court: data[0].court_label };
}

export async function setFixedSlotStatus(input: { id: string; status: "active" | "paused" | "ended" }): Promise<FixedResult> {
  const p = z.object({ id: z.string().uuid(), status: z.enum(["active", "paused", "ended"]) }).safeParse(input);
  if (!p.success) return { ok: false, message: "Datos inválidos." };
  await requireStaff();
  const { error } = await (await createClient()).rpc("set_fixed_slot_status", { p_id: p.data.id, p_status: p.data.status });
  revalidatePath("/panel");
  return { ok: !error, message: error ? msg(error) : "Listo." };
}
