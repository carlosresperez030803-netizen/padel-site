import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { money, timeIn, zonedDayRange, todayIn } from "@/lib/format";
import { fillTemplate, paidNote, TEMPLATE_LABEL, templateFor, waLink, type TemplateKey } from "@/lib/whatsapp";
import type { Notice } from "./notices";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Row = {
  id: string; folio: string | null; status: string; status_reason: string | null; starts_at: string;
  player_name: string | null; player_phone: string | null; deposit_cents: number | null; deposit_due_at: string | null;
  fixed_slot_id?: string | null;
};

const ROW = "id, folio, status, status_reason, starts_at, player_name, player_phone, deposit_cents, deposit_due_at, fixed_slot_id";

/** Listas de P81: por vencer en la próxima hora, vencidos hoy y desplazadas sin resolver. */
export async function loadNotices(supabase: Supabase, club: { id: string; name: string; timezone: string }, templates: unknown) {
  const tz = club.timezone;
  const now = new Date();
  const inOneHour = new Date(now.getTime() + 60 * 60_000).toISOString();
  const today = zonedDayRange(todayIn(tz, now), tz);

  // Las cancelaciones se ven una semana; luego salen solas para no llenar de ruido.
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60_000).toISOString();
  const [{ data: soon }, { data: expiredEvents }, { data: displaced }, { data: cancelEvents }] = await Promise.all([
    supabase.from("bookings").select(ROW).eq("club_id", club.id).eq("status", "reserved")
      .gt("deposit_due_at", now.toISOString()).lte("deposit_due_at", inOneHour).order("deposit_due_at"),
    supabase.from("booking_events").select(`created_at, bookings(${ROW})`).eq("club_id", club.id).eq("kind", "expired")
      .gte("created_at", today.start).lt("created_at", today.end),
    supabase.from("bookings").select(ROW).eq("club_id", club.id).eq("status", "displaced").order("starts_at"),
    // Canceladas por el club (no las que soltó el propio jugador): hay que avisarle.
    supabase.from("booking_events").select(`created_at, bookings(${ROW})`).eq("club_id", club.id).eq("kind", "cancelled")
      .not("created_by", "is", null).gte("created_at", weekAgo).order("created_at", { ascending: false }),
  ]);
  const cancelled = (cancelEvents ?? []).map((e) => e.bookings as unknown as Row)
    // Pausar un turno fijo cancela varias fechas del mismo jugador: no se lista fecha por fecha.
    .filter((b) => b && b.status === "cancelled" && !b.fixed_slot_id && b.starts_at > weekAgo);
  const paidBy = new Map<string, number>();
  if (cancelled.length) {
    const { data: pays } = await supabase.from("payments").select("booking_id, amount_cents").in("booking_id", cancelled.map((b) => b.id));
    for (const p of pays ?? []) paidBy.set(p.booking_id, (paidBy.get(p.booking_id) ?? 0) + p.amount_cents);
  }

  const expired = (expiredEvents ?? []).map((e) => e.bookings as unknown as Row).filter((b) => b && b.status === "expired");
  const all = [...(soon ?? []), ...expired, ...(displaced ?? []), ...cancelled] as Row[];

  // «Contacto realizado» cuenta si es posterior al último cambio de estado de esa reserva.
  const contacted = new Set<string>();
  if (all.length) {
    const { data: events } = await supabase.from("booking_events").select("booking_id, kind, created_at")
      .in("booking_id", all.map((b) => b.id)).order("created_at");
    const last = new Map<string, { change: string; contact: string }>();
    for (const e of events ?? []) {
      const cur = last.get(e.booking_id) ?? { change: "", contact: "" };
      if (e.kind === "contacted") cur.contact = e.created_at;
      else cur.change = e.created_at;
      last.set(e.booking_id, cur);
    }
    for (const [id, t] of last) if (t.contact && t.contact >= t.change) contacted.add(id);
  }

  const toNotice = (b: Row, key: TemplateKey, detail: string): Notice => {
    const values = {
      nombre: b.player_name?.split(" ")[0] ?? "",
      club: club.name,
      fecha: new Intl.DateTimeFormat("es-MX", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(new Date(b.starts_at)).replace(",", ""),
      hora: timeIn(b.starts_at, tz),
      folio: b.folio ?? "",
      vence: b.deposit_due_at ? timeIn(b.deposit_due_at, tz) : "",
      anticipo: money(b.deposit_cents ?? 0),
      motivo: (b.status_reason ?? "").replace(/^./, (c) => c.toLowerCase()),
      pago: paidNote(paidBy.get(b.id) ?? 0, money),
    };
    return {
      bookingId: b.id,
      title: `${b.player_name ?? "Sin nombre"} · folio ${b.folio}`,
      detail,
      href: b.player_phone ? waLink(b.player_phone, fillTemplate(templateFor(key, templates), values)) : null,
      label: TEMPLATE_LABEL[key],
      contacted: contacted.has(b.id),
    };
  };
  const when = (b: Row) => `${new Intl.DateTimeFormat("es-MX", { timeZone: tz, day: "numeric", month: "short" }).format(new Date(b.starts_at))} ${timeIn(b.starts_at, tz)}`;

  return [
    { title: "Apartados por vencer en la próxima hora", tone: "a",
      items: (soon ?? []).map((b) => toNotice(b as Row, "por_vencer", `${when(b as Row)} · vence ${timeIn((b as Row).deposit_due_at!, tz)}`)) },
    { title: "Apartados vencidos hoy", tone: "r",
      items: expired.map((b) => toNotice(b, "vencido", `${when(b)} · sin anticipo`)) },
    { title: "Reservas desplazadas por cierre", tone: "r",
      items: (displaced ?? []).map((b) => toNotice(b as Row, "desplazada", `${when(b as Row)} · ${(b as Row).status_reason ?? ""}`)) },
    { title: "Canceladas por el club", tone: "r",
      items: cancelled.map((b) => toNotice(b, "cancelada", `${when(b)} · ${b.status_reason ?? ""}`)) },
  ];
}
