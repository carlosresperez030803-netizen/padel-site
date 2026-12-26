"use server";

import { revalidatePath } from "next/cache";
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
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    tagline: z.string().trim().max(120),
    whatsapp: z.union([z.literal(""), z.string().regex(/^\d{10}$/)]),
    legalName: z.string().trim().max(160),
    privacyEmail: z.union([z.literal(""), z.string().trim().email().max(160)]),
  }).safeParse({ legalName: f.get("legalName") ?? "", privacyEmail: String(f.get("privacyEmail") ?? "").trim(), name: f.get("name"), city: f.get("city"), color: f.get("color"), accent: f.get("accent") ?? f.get("color"), tagline: f.get("tagline") ?? "", whatsapp: String(f.get("whatsapp") ?? "").replace(/\D/g, "").slice(-10) });
  if (!p.success) return bad("Revisa el nombre, los colores, el WhatsApp de 10 dígitos y el correo de privacidad.");
  const { error } = await ctx.supabase.from("clubs")
    .update({ name: p.data.name, city: p.data.city || null, primary_color: p.data.color, accent_color: p.data.accent, tagline: p.data.tagline || null, whatsapp_phone: p.data.whatsapp ? `+52${p.data.whatsapp}` : null, legal_name: p.data.legalName.length >= 2 ? p.data.legalName : null, privacy_email: p.data.privacyEmail || null })
    .eq("id", ctx.staff.club.id);
  if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  revalidatePath("/panel");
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
    bankName: z.string().trim().max(60),
    bankHolder: z.string().trim().max(90),
    clabe: z.string().regex(/^(\d{18})?$/),
  }).safeParse({
    holdWeb: Number(f.get("holdWeb")), holdReception: Number(f.get("holdReception")), deadline: Number(f.get("deadline")),
    mode: f.get("mode"), fixed: pesos(f.get("fixed")) || 0, percent: Number(f.get("percent")) || 30,
    transfer: f.get("transfer") ?? "", policy: f.get("policy") ?? "",
    bankName: f.get("bankName") ?? "", bankHolder: f.get("bankHolder") ?? "", clabe: String(f.get("clabe") ?? "").replace(/\D/g, ""),
  });
  if (!p.success || durations.length === 0) return bad("Revisa los minutos, el anticipo, la CLABE (18 dígitos) y elige al menos una duración.");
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
    bank_name: d.bankName.length >= 2 ? d.bankName : null,
    bank_holder: d.bankHolder.length >= 2 ? d.bankHolder : null,
    bank_clabe: d.clabe || null,
    updated_at: new Date().toISOString(),
  }).eq("club_id", ctx.staff.club.id);
  if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  revalidatePath("/panel");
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
  revalidatePath("/panel");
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
  revalidatePath("/panel");
  return OK;
}

export async function saveCourts(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  for (const id of f.getAll("courtId").map(String)) {
    const label = z.string().trim().min(1).max(20).safeParse(f.get(`label-${id}`));
    const desc = z.string().trim().max(160).safeParse(f.get(`desc-${id}`) ?? "");
    if (!z.string().uuid().safeParse(id).success || !label.success || !desc.success) return bad("Cada cancha necesita un nombre corto.");
    const { error } = await ctx.supabase.from("courts")
      .update({ label: label.data, is_active: f.get(`active-${id}`) === "on", description: desc.data || null })
      .eq("id", id).eq("club_id", ctx.staff.club.id);
    if (error) return bad(error.code === "23505" ? "Dos canchas no pueden llamarse igual." : "No se pudo guardar. Intenta de nuevo.");
  }
  revalidatePath("/panel");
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
  revalidatePath("/panel");
  return OK;
}

// ─── Club y Arena: equipo, clases y torneos ─────────────────────────────────
const money = z.number().int().min(0).max(10_000_00);

export async function saveEquipment(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const club = ctx.staff.club.id;
  for (const id of f.getAll("itemId").map(String)) {
    const p = z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(60), price: money, stock: z.number().int().min(0).max(500) })
      .safeParse({ id, name: f.get(`name-${id}`), price: pesos(f.get(`price-${id}`)), stock: Number(f.get(`stock-${id}`)) });
    if (!p.success) return bad("Revisa el nombre, el precio y las piezas de cada artículo.");
    const { error } = await ctx.supabase.from("equipment_items")
      .update({ name: p.data.name, price_cents: p.data.price, stock: p.data.stock, is_active: f.get(`active-${id}`) === "on" })
      .eq("id", id).eq("club_id", club);
    if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  }
  const newName = String(f.get("new-name") ?? "").trim();
  if (newName) {
    const p = z.object({ name: z.string().min(1).max(60), price: money, stock: z.number().int().min(0).max(500) })
      .safeParse({ name: newName, price: pesos(f.get("new-price")), stock: Number(f.get("new-stock")) });
    if (!p.success) return bad("Revisa el artículo nuevo.");
    const { error } = await ctx.supabase.from("equipment_items").insert({ club_id: club, name: p.data.name, price_cents: p.data.price, stock: p.data.stock });
    if (error) return bad("No se pudo agregar el artículo.");
  }
  revalidatePath("/panel");
  return OK;
}

export async function saveClasses(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const club = ctx.staff.club.id;
  for (const id of f.getAll("classId").map(String)) {
    const p = z.object({ id: z.string().uuid(), capacity: z.number().int().min(1).max(16), price: money })
      .safeParse({ id, capacity: Number(f.get(`cap-${id}`)), price: pesos(f.get(`price-${id}`)) });
    if (!p.success) return bad("Revisa el cupo (1 a 16) y el precio de cada clase.");
    const { error } = await ctx.supabase.from("classes")
      .update({ capacity: p.data.capacity, price_cents: p.data.price, is_active: f.get(`active-${id}`) === "on" })
      .eq("id", id).eq("club_id", club);
    if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  }
  const title = String(f.get("new-title") ?? "").trim();
  if (title) {
    const p = z.object({
      title: z.string().min(2).max(60), coach: z.string().trim().min(2).max(60), level: z.string().trim().max(40),
      weekday: z.number().int().min(0).max(6), at: time, minutes: z.number().int().min(30).max(180),
      capacity: z.number().int().min(1).max(16), price: money, court: z.union([z.literal(""), z.string().uuid()]), venue: z.string().uuid(),
    }).safeParse({
      title, coach: f.get("new-coach"), level: f.get("new-level") ?? "", weekday: Number(f.get("new-weekday")), at: f.get("new-at"),
      minutes: Number(f.get("new-minutes")), capacity: Number(f.get("new-capacity")), price: pesos(f.get("new-price")),
      court: f.get("new-court") ?? "", venue: f.get("venueId"),
    });
    if (!p.success) return bad("Revisa la clase nueva: profesor, día, hora, duración, cupo y precio.");
    const d = p.data;
    const { error } = await ctx.supabase.from("classes").insert({
      club_id: club, venue_id: d.venue, court_id: d.court || null, title: d.title, coach: d.coach, level: d.level || null,
      weekday: d.weekday, starts_at: d.at, duration_minutes: d.minutes, capacity: d.capacity, price_cents: d.price,
    });
    if (error) return bad("No se pudo agregar la clase.");
  }
  revalidatePath("/panel");
  return OK;
}

export async function saveTournaments(_: SaveState, f: FormData): Promise<SaveState> {
  const ctx = await owner();
  if (!ctx) return bad("Solo el propietario puede cambiar la configuración.");
  const club = ctx.staff.club.id;
  for (const id of f.getAll("tournamentId").map(String)) {
    if (!z.string().uuid().safeParse(id).success) return bad("No encontramos el torneo.");
    const { error } = await ctx.supabase.from("tournaments").update({ registration_open: f.get(`open-${id}`) === "on" }).eq("id", id).eq("club_id", club);
    if (error) return bad("No se pudo guardar. Intenta de nuevo.");
  }
  const name = String(f.get("new-name") ?? "").trim();
  if (name) {
    const cats = String(f.get("new-categories") ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const m = x.match(/^(.{1,40}?)\s*[:=]\s*(\d{1,2})$/);
      return m ? { name: m[1].trim(), capacity: Number(m[2]) } : { name: x.slice(0, 40), capacity: 16 };
    });
    const p = z.object({
      name: z.string().min(3).max(80), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), entry: money, description: z.string().trim().max(300),
      cats: z.array(z.object({ name: z.string().min(1).max(40), capacity: z.number().int().min(2).max(64) })).min(1).max(8),
    }).safeParse({ name, date: f.get("new-date"), entry: pesos(f.get("new-entry")), description: f.get("new-description") ?? "", cats });
    if (!p.success) return bad("Revisa el torneo nuevo: nombre, fecha, inscripción y al menos una categoría (por ejemplo «4.ª: 16»).");
    const d = p.data;
    const { data: t, error } = await ctx.supabase.from("tournaments")
      .insert({ club_id: club, name: d.name, starts_on: d.date, entry_cents: d.entry, description: d.description || null }).select("id").single();
    if (error || !t) return bad("No se pudo crear el torneo.");
    const ins = await ctx.supabase.from("tournament_categories").insert(d.cats.map((c) => ({ club_id: club, tournament_id: t.id, name: c.name, capacity: c.capacity })));
    if (ins.error) return bad(ins.error.code === "23505" ? "Dos categorías no pueden llamarse igual." : "No se pudieron crear las categorías.");
  }
  revalidatePath("/panel");
  return OK;
}
