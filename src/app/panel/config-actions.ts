"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import { DEFAULT_TEMPLATES, type TemplateKey } from "@/lib/whatsapp";

// Configuración del club (D-18): solo el propietario. RLS lo garantiza; aquí se valida la entrada.
export type SaveState = { ok: boolean; message: string } | null;
const OK: SaveState = { ok: true, message: "Guardado" };
const bad = (message: string): SaveState => ({ ok: false, message });

async function owner() {
  const staff = await requireStaff();
  if (staff.role !== "owner") return null;
  return { staff, supabase: await createClient() };
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const pesos = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "").replace(",", ".")) * 100);

export async function saveClub(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const p = z.object({
    name: z.string().trim().min(2).max(120),
    city: z.string().trim().max(80),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    whatsapp: z.string().trim().regex(/^\d{10}$/),
  }).safeParse({ name: f.get("name"), city: f.get("city"), color: f.get("color"), whatsapp: String(f.get("whatsapp") ?? "").replace(/\D/g, "").slice(-10) });
  if (!p.success) return bad("Revisa el nombre, el color y el WhatsApp de 10 dígitos.");
  const { error } = await ctx.supabase.from("clubs")
    .update({ name: p.data.name, city: p.data.city || null, primary_color: p.data.color, whatsapp_phone: `+52${p.data.whatsapp}` })
    .eq("id", ctx.staff.club.id);
  if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  refresh();
  return OK;
}

export async function saveRules(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const durations = f.getAll("durations").map(Number).filter((n) => [60, 90, 120].includes(n));
  const p = z.object({
    holdWeb: z.number().int().min(1).max(60),
    holdReception: z.number().int().min(1).max(120),
    deadline: z.number().int().min(1).max(168),
    mode: z.enum(["fixed", "percent", "none"]),
    fixed: z.number().int().min(0).max(10_000_00),
    percent: z.number().int().min(1).max(100),
    transfer: z.string().trim().max(500),
    policy: z.string().trim().max(800),
  }).safeParse({
    holdWeb: Number(f.get("holdWeb")), holdReception: Number(f.get("holdReception")), deadline: Number(f.get("deadline")),
    mode: f.get("mode"), fixed: pesos(f.get("fixed")) || 0, percent: Number(f.get("percent")) || 30,
    transfer: f.get("transfer") ?? "", policy: f.get("policy") ?? "",
  });
  if (!p.success || durations.length === 0) return bad("Revisa los minutos, el anticipo y elige al menos una duración.");
  const d = p.data;
  const { error } = await ctx.supabase.from("club_settings").update({
    allowed_durations_minutes: durations,
    hold_minutes_web: d.holdWeb,
    hold_minutes_reception: d.holdReception,
    deposit_deadline_hours: d.deadline,
    deposit_mode: d.mode,
    deposit_fixed_cents: d.mode === "fixed" ? d.fixed : null,
    deposit_percent: d.mode === "percent" ? d.percent : null,
    transfer_instructions: d.transfer || null,
    cancellation_policy: d.policy || null,
    updated_at: new Date().toISOString(),
  }).eq("club_id", ctx.staff.club.id);
  if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  refresh();
  return OK;
}

export async function saveHours(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const venueId = z.string().uuid().safeParse(f.get("venueId"));
  if (!venueId.success) return bad("No encontramos la sede.");
  const rows: { club_id: string; venue_id: string; weekday: number; opens_at: string; closes_at: string }[] = [];
  for (let wd = 0; wd < 7; wd++) {
    if (f.get(`open-${wd}`) !== "on") continue;
    const o = time.safeParse(f.get(`from-${wd}`));
    const c = time.safeParse(f.get(`to-${wd}`));
    if (!o.success || !c.success) return bad("Revisa las horas de apertura y cierre.");
    rows.push({ club_id: ctx.staff.club.id, venue_id: venueId.data, weekday: wd, opens_at: o.data, closes_at: c.data });
  }
  const del = await ctx.supabase.from("opening_hours").delete().eq("club_id", ctx.staff.club.id).eq("venue_id", venueId.data);
  if (del.error) return bad("No se pudo guardar. Intenta de nuevo.");
  if (rows.length) {
    const ins = await ctx.supabase.from("opening_hours").insert(rows);
    if (ins.error) return bad("No se pudo guardar. Intenta de nuevo.");
  }
  refresh();
  return OK;
}

export async function saveRates(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const ids = f.getAll("rateId").map(String);
  for (const id of ids) {
    const price = pesos(f.get(`price-${id}`));
    if (!z.string().uuid().safeParse(id).success || !(price >= 0) || price > 10_000_00) return bad("Revisa los precios.");
    const { error } = await ctx.supabase.from("rates").update({ price_cents: price }).eq("id", id).eq("club_id", ctx.staff.club.id);
    if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  }
  refresh();
  return OK;
}

export async function saveCourts(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  for (const id of f.getAll("courtId").map(String)) {
    const label = z.string().trim().min(1).max(20).safeParse(f.get(`label-${id}`));
    if (!z.string().uuid().safeParse(id).success || !label.success) return bad("Cada cancha necesita un nombre corto.");
    const { error } = await ctx.supabase.from("courts")
      .update({ label: label.data, is_active: f.get(`active-${id}`) === "on" })
      .eq("id", id).eq("club_id", ctx.staff.club.id);
    if (error) return bad(error.code === "23505" ? "Dos canchas no pueden llamarse igual." : "No se pudo guardar. Intenta de nuevo.");
  }
  refresh();
  return OK;
}

export async function saveTemplates(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const out: Partial<Record<TemplateKey, string>> = {};
  for (const k of Object.keys(DEFAULT_TEMPLATES) as TemplateKey[]) {
    const v = String(f.get(k) ?? "").trim();
    if (v.length > 600) return bad("Cada texto puede tener hasta 600 caracteres.");
    if (v && v !== DEFAULT_TEMPLATES[k]) out[k] = v;
  }
  const { error } = await ctx.supabase.from("club_settings").update({ whatsapp_templates: out, updated_at: new Date().toISOString() }).eq("club_id", ctx.staff.club.id);
  if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  refresh();
  return OK;
}
