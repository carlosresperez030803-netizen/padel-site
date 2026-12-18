#!/usr/bin/env node
// Alta de un club a partir de un archivo de configuración (D-18: un club nuevo es configuración).
//
//   node scripts/club-sql.mjs clubs/ejemplo.json [--plan club] [--slug otro-slug] [--passwords archivo]
//
// Escribe en la salida estándar el SQL que crea el club con su sede, canchas, horario, tarifas,
// equipo, clases, torneos y personal. Se aplica con psql (local o en la nube). Si el slug ya
// existe, el SQL falla sin tocar nada. Las contraseñas del personal no van en el archivo:
// se generan al azar y se guardan en el archivo de --passwords (que no se sube al repositorio).

import { readFileSync, appendFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const pesos = z.number().nonnegative().max(100000);
const weekday = z.number().int().min(0).max(6);

const Config = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
  name: z.string().min(1).max(120),
  plan: z.enum(["directa", "club", "arena"]),
  city: z.string().min(2).max(60),
  timezone: z.string().default("America/Merida"),
  whatsapp: z.string().regex(/^\+[1-9]\d{7,14}$/).optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  tagline: z.string().max(120).optional(),
  logoUrl: z.string().url().optional(),
  venue: z.object({ name: z.string().min(1).max(120), address: z.string().max(200).optional() }),
  courts: z.array(z.object({ label: z.string().min(1).max(20), covered: z.boolean(), description: z.string().max(160).optional() })).min(1).max(40),
  hours: z.array(z.object({ days: z.array(weekday).min(1), from: hhmm, to: hhmm })).min(1),
  granularityMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]).default(30),
  durations: z.array(z.number().int().min(30).max(240)).min(1),
  holdMinutesWeb: z.number().int().min(1).max(60).default(7),
  deposit: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("fixed"), pesos }),
    z.object({ mode: z.literal("percent"), percent: z.number().int().min(1).max(100) }),
    z.object({ mode: z.literal("none") }),
  ]),
  depositDeadlineHours: z.number().int().min(1).max(168).default(12),
  transferInstructions: z.string().max(500).optional(),
  cancellationPolicy: z.string().max(500).optional(),
  rates: z.array(z.object({ name: z.string().min(1).max(60), days: z.array(weekday).min(1), from: hhmm, to: hhmm, minutes: z.number().int().min(30).max(240), pesos })).min(1),
  equipment: z.array(z.object({ name: z.string().min(1).max(60), pesos, stock: z.number().int().min(0).max(500) })).default([]),
  classes: z.array(z.object({
    title: z.string().min(2).max(60), coach: z.string().min(2).max(60), level: z.string().max(40).optional(),
    weekday, at: hhmm, minutes: z.number().int().min(30).max(180), capacity: z.number().int().min(1).max(16), pesos, court: z.string().optional(),
  })).default([]),
  tournaments: z.array(z.object({
    name: z.string().min(3).max(80), startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().max(300).optional(),
    entryPesos: pesos, categories: z.array(z.object({ name: z.string().min(1).max(40), capacity: z.number().int().min(2).max(64) })).min(1),
  })).default([]),
  staff: z.array(z.object({ email: z.string().email(), role: z.enum(["owner", "reception"]) })).default([]),
  // Identidad (opcional): estilo del producto y fotos, frases y galería del club.
  identity: z.object({
    style: z.enum(["comunidad", "deportivo"]), heroImage: z.string().url().startsWith("https://").optional(),
    title: z.string().min(2).max(80).optional(), lead: z.string().max(200).optional(), note: z.string().max(40).optional(),
    instagram: z.string().regex(/^[A-Za-z0-9._]{1,30}$/).optional(),
    gallery: z.array(z.object({ url: z.string().url().startsWith("https://"), caption: z.string().max(40) })).max(8).default([]),
  }).optional(),
  // Cocina del club (opcional): menú solo para consultar en la página de Club y Arena.
  kitchen: z.object({
    name: z.string().min(2).max(60), tagline: z.string().max(120).optional(), hours: z.string().max(120).optional(),
    note: z.string().max(300).optional(), accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    items: z.array(z.object({ section: z.string().min(2).max(40), name: z.string().min(2).max(80), description: z.string().max(200).optional(), pesos: pesos.optional() })).min(1),
  }).optional(),
});

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const flag = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
if (!file) {
  console.error("Uso: node scripts/club-sql.mjs clubs/archivo.json [--plan directa|club|arena] [--slug nuevo-slug] [--name «Nombre»] [--passwords archivo]");
  process.exit(1);
}
const raw = JSON.parse(readFileSync(file, "utf8"));
for (const k of ["plan", "slug", "name"]) if (flag(k)) raw[k] = flag(k);
if (flag("slug") && Array.isArray(raw.staff)) {
  // Cada copia lleva su propio personal: dueno+slug@dominio.
  raw.staff = raw.staff.map((s) => ({ ...s, email: s.email.replace("@", `+${raw.slug}@`) }));
}
const parsed = Config.safeParse(raw);
if (!parsed.success) {
  console.error("Configuración inválida:\n" + parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}
const c = parsed.data;
if (c.plan === "directa" && (c.classes.length || c.equipment.length)) console.error("Aviso: Directa no muestra clases ni equipo; quedan guardados por si sube de plan.");
if (c.plan !== "arena" && c.tournaments.length) console.error("Aviso: solo Arena muestra torneos; quedan guardados por si sube de plan.");
const labels = new Set(c.courts.map((x) => x.label));
for (const k of c.classes) if (k.court && !labels.has(k.court)) { console.error(`La clase «${k.title}» usa la cancha ${k.court}, que no existe.`); process.exit(1); }

const q = (v) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const cents = (p) => Math.round(p * 100);
const clubId = randomUUID();
const venueId = randomUUID();
const courtIds = Object.fromEntries(c.courts.map((x) => [x.label, randomUUID()]));

const out = [];
out.push(`-- Alta de ${c.name} (${c.slug}), plan ${c.plan}. Generado por scripts/club-sql.mjs.`);
out.push("begin;");
out.push(`insert into public.clubs (id, slug, name, plan, timezone, city, whatsapp_phone, primary_color, accent_color, tagline, logo_url) values (${[clubId, c.slug, c.name, c.plan, c.timezone, c.city, c.whatsapp, c.primaryColor, c.accentColor, c.tagline, c.logoUrl].map(q).join(", ")});`);
const dep = c.deposit;
out.push(`insert into public.club_settings (club_id, hold_minutes_web, slot_granularity_minutes, allowed_durations_minutes, deposit_mode, deposit_fixed_cents, deposit_percent, deposit_deadline_hours, transfer_instructions, cancellation_policy) values (${q(clubId)}, ${c.holdMinutesWeb}, ${c.granularityMinutes}, '{${c.durations.join(",")}}', ${q(dep.mode)}, ${dep.mode === "fixed" ? cents(dep.pesos) : "null"}, ${dep.mode === "percent" ? dep.percent : "null"}, ${c.depositDeadlineHours}, ${q(c.transferInstructions)}, ${q(c.cancellationPolicy)});`);
out.push(`insert into public.venues (id, club_id, name, address) values (${[venueId, clubId, c.venue.name, c.venue.address].map(q).join(", ")});`);
c.courts.forEach((x, i) => out.push(`insert into public.courts (id, club_id, venue_id, label, is_covered, assign_order, description) values (${[courtIds[x.label], clubId, venueId, x.label].map(q).join(", ")}, ${x.covered}, ${i + 1}, ${q(x.description)});`));
for (const h of c.hours) for (const d of h.days) out.push(`insert into public.opening_hours (club_id, venue_id, weekday, opens_at, closes_at) values (${q(clubId)}, ${q(venueId)}, ${d}, ${q(h.from)}, ${q(h.to)});`);
for (const r of c.rates) out.push(`insert into public.rates (club_id, venue_id, name, weekdays, starts_at, ends_at, duration_minutes, price_cents) values (${q(clubId)}, ${q(venueId)}, ${q(r.name)}, '{${r.days.join(",")}}', ${q(r.from)}, ${q(r.to)}, ${r.minutes}, ${cents(r.pesos)});`);
for (const e of c.equipment) out.push(`insert into public.equipment_items (club_id, name, price_cents, stock) values (${q(clubId)}, ${q(e.name)}, ${cents(e.pesos)}, ${e.stock});`);
for (const k of c.classes) out.push(`insert into public.classes (club_id, venue_id, court_id, title, coach, level, weekday, starts_at, duration_minutes, capacity, price_cents) values (${q(clubId)}, ${q(venueId)}, ${k.court ? q(courtIds[k.court]) : "null"}, ${q(k.title)}, ${q(k.coach)}, ${q(k.level)}, ${k.weekday}, ${q(k.at)}, ${k.minutes}, ${k.capacity}, ${cents(k.pesos)});`);
if (c.identity) {
  const i = c.identity;
  out.push(`insert into public.club_identity (club_id, style, hero_image_url, hero_title, hero_lead, hero_note, instagram, gallery) values (${[clubId, i.style, i.heroImage, i.title, i.lead, i.note, i.instagram, JSON.stringify(i.gallery)].map(q).join(", ")});`);
}
if (c.kitchen && c.plan !== "arena") console.error("Aviso: la cocina solo se muestra en Arena.");
if (c.kitchen) {
  const k = c.kitchen;
  out.push(`insert into public.club_kitchens (club_id, name, tagline, hours, note, accent_color) values (${[clubId, k.name, k.tagline, k.hours, k.note, k.accentColor].map(q).join(", ")});`);
  k.items.forEach((it, i) => out.push(`insert into public.menu_items (club_id, section, name, description, price_cents, sort) values (${[clubId, it.section, it.name, it.description].map(q).join(", ")}, ${it.pesos == null ? "null" : cents(it.pesos)}, ${i});`));
}
for (const t of c.tournaments) {
  const tid = randomUUID();
  out.push(`insert into public.tournaments (id, club_id, name, starts_on, description, entry_cents) values (${[tid, clubId, t.name, t.startsOn, t.description].map(q).join(", ")}, ${cents(t.entryPesos)});`);
  for (const k of t.categories) out.push(`insert into public.tournament_categories (club_id, tournament_id, name, capacity) values (${q(clubId)}, ${q(tid)}, ${q(k.name)}, ${k.capacity});`);
}

const pwFile = flag("passwords");
for (const s of c.staff) {
  const uid = randomUUID();
  const pw = randomBytes(9).toString("base64url");
  out.push(`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change_token_new, email_change) values ('00000000-0000-0000-0000-000000000000', ${q(uid)}, 'authenticated', 'authenticated', ${q(s.email)}, extensions.crypt(${q(pw)}, extensions.gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}', '', '', '', '');`);
  out.push(`insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values (gen_random_uuid(), ${q(uid)}, ${q(uid)}, jsonb_build_object('sub', ${q(uid)}, 'email', ${q(s.email)}, 'email_verified', true), 'email', now(), now(), now());`);
  out.push(`insert into public.club_members (club_id, user_id, role) values (${q(clubId)}, ${q(uid)}, ${q(s.role)});`);
  if (pwFile) appendFileSync(pwFile, `${c.slug}\t${s.role}\t${s.email}\t${pw}\n`);
  else console.error(`Contraseña de ${s.email}: ${pw}`);
}
out.push("commit;");
process.stdout.write(out.join("\n") + "\n");
