"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import type { Database } from "@/lib/supabase/database.types";

// Promociones (Club y Arena). Solo el propietario; las funciones SQL lo vuelven a verificar.

export type PromoResult = { ok: boolean; message: string };

const ERR: Record<string, string> = {
  code_taken: "Ese código ya existe en el club. Usa otro.",
  not_allowed: "Solo el propietario maneja promociones.",
  feature_not_in_plan: "Las promociones son de los planes Club y Arena.",
};

const time = z.string().regex(/^\d{2}:\d{2}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal(""));

export async function savePromotion(_: PromoResult | null, f: FormData): Promise<PromoResult> {
  const staff = await requireStaff();
  if (staff.role !== "owner") return { ok: false, message: ERR.not_allowed };
  const p = z.object({
    kind: z.enum(["schedule", "code"]),
    name: z.string().trim().min(2).max(60),
    code: z.string().trim().max(20).optional(),
    off: z.enum(["percent", "amount"]),
    value: z.coerce.number().positive().max(100000),
    weekdays: z.array(z.coerce.number().int().min(0).max(6)).max(7),
    from: time.optional(), to: time.optional(),
    validFrom: date, validUntil: date,
    maxUses: z.coerce.number().int().min(1).max(100000).optional().or(z.literal("")),
    oncePerPhone: z.literal("on").optional(),
  }).safeParse({ ...Object.fromEntries(f), weekdays: f.getAll("weekdays") });
  if (!p.success) return { ok: false, message: "Revisa nombre, descuento y vigencia." };
  const d = p.data;

  if (d.off === "percent" && (d.value < 1 || d.value > 90 || !Number.isInteger(d.value))) return { ok: false, message: "El porcentaje va de 1 a 90." };
  if (d.kind === "code" && !/^[A-Za-z0-9]{3,20}$/.test(d.code ?? "")) return { ok: false, message: "El código lleva de 3 a 20 letras o números, sin espacios." };
  if (d.kind === "schedule") {
    if (!d.weekdays.length) return { ok: false, message: "Elige al menos un día." };
    if (!d.from || !d.to || d.from >= d.to) return { ok: false, message: "La hora final debe ser después de la inicial." };
  }
  if (d.validFrom && d.validUntil && d.validUntil < d.validFrom) return { ok: false, message: "La fecha final debe ser después de la inicial." };

  // Los campos que no aplican van en null; la función SQL los ignora según el tipo.
  const args = {
    p_club_id: staff.club.id, p_id: null, p_name: d.name, p_kind: d.kind, p_code: d.kind === "code" ? d.code : null,
    p_percent_off: d.off === "percent" ? d.value : null, p_amount_off_cents: d.off === "amount" ? Math.round(d.value * 100) : null,
    p_weekdays: d.kind === "schedule" ? d.weekdays : null, p_starts_time: d.from ?? null, p_ends_time: d.to ?? null,
    p_valid_from: d.validFrom || null, p_valid_until: d.validUntil || null,
    p_max_uses: typeof d.maxUses === "number" ? d.maxUses : null, p_once_per_phone: d.oncePerPhone === "on",
  };
  const { error } = await (await createClient()).rpc("save_promotion", args as unknown as Database["public"]["Functions"]["save_promotion"]["Args"]);
  if (error) { return { ok: false, message: ERR[error.message] ?? "No se pudo guardar. Revisa los datos." }; }
  revalidatePath("/panel");
  return { ok: true, message: d.kind === "code" ? `Código ${d.code!.toUpperCase()} listo.` : "Promoción activa. El precio ya sale rebajado en la página." };
}

export async function setPromotionActive(input: { id: string; active: boolean }): Promise<PromoResult> {
  const staff = await requireStaff();
  if (staff.role !== "owner") return { ok: false, message: ERR.not_allowed };
  const p = z.object({ id: z.string().uuid(), active: z.boolean() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Promoción inválida." };
  const { error } = await (await createClient()).rpc("set_promotion_active", { p_id: p.data.id, p_active: p.data.active });
  if (error) return { ok: false, message: ERR[error.message] ?? "No se pudo cambiar." };
  revalidatePath("/panel");
  return { ok: true, message: "" };
}
