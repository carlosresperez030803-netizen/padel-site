"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireStaff } from "@/lib/staff";
import { normalizeMxPhone } from "@/lib/format";

// Clases y torneos desde su propia pestaña. El cupo lo decide quien da la clase (P53).
// RLS limita la escritura de clases al propietario; las funciones SQL validan el club.

type R = { ok: boolean; message: string };
const ownerOnly: R = { ok: false, message: "Solo el propietario puede hacer este cambio." };

async function asOwner() {
  const staff = await requireStaff();
  return staff.role === "owner" ? { staff, supabase: await createClient() } : null;
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export async function createClass(input: {
  title: string; coach: string; level: string; weekday: number; at: string; minutes: number; capacity: number; price: number; court: string;
}): Promise<R> {
  const ctx = await asOwner();
  if (!ctx) return ownerOnly;
  const p = z.object({
    title: z.string().trim().min(2).max(60), coach: z.string().trim().min(2).max(60), level: z.string().trim().max(40),
    weekday: z.number().int().min(0).max(6), at: time, minutes: z.number().int().min(30).max(180),
    capacity: z.number().int().min(1).max(16), price: z.number().int().min(0).max(10_000_00), court: z.union([z.literal(""), z.uuid()]),
  }).safeParse(input);
  if (!p.success) return { ok: false, message: "Revisa nombre, profesor, día, hora, duración, cupo (1 a 16) y precio." };
  const { data: venue } = await ctx.supabase.from("venues").select("id").eq("club_id", ctx.staff.club.id).limit(1).single();
  if (!venue) return { ok: false, message: "El club no tiene sede configurada." };
  const d = p.data;
  const { error } = await ctx.supabase.from("classes").insert({
    club_id: ctx.staff.club.id, venue_id: venue.id, court_id: d.court || null, title: d.title, coach: d.coach, level: d.level || null,
    weekday: d.weekday, starts_at: d.at, duration_minutes: d.minutes, capacity: d.capacity, price_cents: d.price,
  });
  if (error) return { ok: false, message: "No se pudo crear la clase." };
  revalidatePath("/panel");
  return { ok: true, message: "Clase creada. Ya aparece en la página del club." };
}

export async function updateClass(input: { id: string; capacity?: number; active?: boolean }): Promise<R> {
  const ctx = await asOwner();
  if (!ctx) return ownerOnly;
  const p = z.object({ id: z.uuid(), capacity: z.number().int().min(1).max(16).optional(), active: z.boolean().optional() }).safeParse(input);
  if (!p.success) return { ok: false, message: "El cupo va de 1 a 16 personas." };
  const patch: { capacity?: number; is_active?: boolean } = {};
  if (p.data.capacity !== undefined) patch.capacity = p.data.capacity;
  if (p.data.active !== undefined) patch.is_active = p.data.active;
  const { error } = await ctx.supabase.from("classes").update(patch).eq("id", p.data.id).eq("club_id", ctx.staff.club.id);
  if (error) return { ok: false, message: "No se pudo guardar. Intenta de nuevo." };
  revalidatePath("/panel");
  return { ok: true, message: "Guardado." };
}

export async function deleteClass(input: { id: string }): Promise<R> {
  const ctx = await asOwner();
  if (!ctx) return ownerOnly;
  const p = z.object({ id: z.uuid() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Clase inválida." };
  const { error } = await ctx.supabase.from("classes").delete().eq("id", p.data.id).eq("club_id", ctx.staff.club.id);
  if (error) return { ok: false, message: "No se pudo eliminar. Intenta de nuevo." };
  revalidatePath("/panel");
  return { ok: true, message: "Clase eliminada." };
}

const ENROLL_ERR: Record<string, string> = {
  class_full: "La clase ya está llena. Sube el cupo si quieres agregar a alguien más.",
  already_enrolled: "Ese número ya está inscrito en esta fecha.",
  session_not_available: "Esa fecha ya pasó o todavía no abre.",
  class_not_found: "La clase está pausada o ya no existe.",
};

/** Recepción o el profesor anotan a alguien que llegó por teléfono o en persona. */
export async function addStudent(input: { classId: string; date: string; name: string; phone: string }): Promise<R> {
  const staff = await requireStaff();
  const p = z.object({
    classId: z.uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().trim().min(2).max(80), phone: z.string().max(20),
  }).safeParse(input);
  if (!p.success) return { ok: false, message: "Escribe el nombre." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, message: "Escribe un celular de 10 dígitos." };
  // enroll_class solo la ejecuta el servidor: antes se confirma que la clase sea de este club.
  const { data: k } = await (await createClient()).from("classes").select("id").eq("id", p.data.classId).eq("club_id", staff.club.id).maybeSingle();
  if (!k) return { ok: false, message: ENROLL_ERR.class_not_found };
  const { error } = await createServiceClient().rpc("enroll_class", {
    p_class_id: p.data.classId, p_session_date: p.data.date, p_player_name: p.data.name, p_player_phone: phone,
  });
  if (error) return { ok: false, message: ENROLL_ERR[error.message] ?? "No se pudo inscribir. Intenta de nuevo." };
  revalidatePath("/panel");
  return { ok: true, message: `${p.data.name} quedó inscrito.` };
}

export async function deleteTournament(input: { id: string }): Promise<R> {
  const ctx = await asOwner();
  if (!ctx) return ownerOnly;
  const p = z.object({ id: z.uuid() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Torneo inválido." };
  const { error } = await ctx.supabase.rpc("delete_tournament", { p_tournament_id: p.data.id });
  if (error) return { ok: false, message: "No se pudo eliminar. Intenta de nuevo." };
  revalidatePath("/panel");
  return { ok: true, message: "Torneo eliminado." };
}
