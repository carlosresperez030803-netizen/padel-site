import "server-only";
import { createClient } from "@/lib/supabase/server";
import { zonedDayRange } from "@/lib/format";

// Reportes históricos de ocupación e ingresos (anexo B: Club y Arena · P62, D-15).
// Todo se calcula con la sesión del propietario: RLS limita los datos a su club.

const OCCUPYING = ["reserved", "confirmed", "in_review", "completed", "no_show"] as ("reserved" | "confirmed" | "in_review" | "completed" | "no_show")[];
const METHOD = { cash: "Efectivo", transfer: "Transferencia", card: "Tarjeta" } as const;
const STATUS: Record<string, string> = {
  reserved: "Apartada", confirmed: "Confirmada", in_review: "En revisión", completed: "Finalizada",
  no_show: "No llegó", cancelled: "Cancelada", expired: "Vencida", displaced: "Desplazada",
};
const PAY: Record<string, string> = {
  not_required: "Sin anticipo", pending: "Pendiente", deposit_received: "Anticipo recibido", paid: "Pagada",
  to_review: "Por revisar", refunded_partial: "Reembolso parcial", refunded: "Reembolsada", credit: "Saldo a favor",
};
export const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** PostgREST devuelve como máximo 1,000 filas por consulta: se pide por páginas. */
async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export type Period = { from: string; to: string };

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1;
}
export function previousPeriod(p: Period): Period {
  const n = daysBetween(p.from, p.to);
  return { from: addDays(p.from, -n), to: addDays(p.from, -1) };
}

/** Partes de una fecha en la zona del club. */
const formatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(iso: string, timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    formatters.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}
/** Hora local como Date «flotante» (para que Excel muestre la hora del club, no UTC). */
export function localDate(iso: string, timeZone: string) {
  const p = partsIn(iso, timeZone);
  const [y, m, d] = p.date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, p.hour, p.minute));
}

const toH = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;

export type Totals = {
  bookings: number; hours: number; openHours: number; occupancy: number;
  rentCents: number; equipmentCents: number; collectedCents: number; pendingCents: number;
  cancelled: number; noShow: number; web: number; reception: number;
  classCents: number; classSpots: number; tournamentCents: number; tournamentPairs: number;
};

export async function loadReport(clubId: string, timeZone: string, period: Period, opts: { withDetail: boolean; plan: string }) {
  const supabase = await createClient();
  const start = zonedDayRange(period.from, timeZone).start;
  const end = zonedDayRange(period.to, timeZone).end;

  const [{ data: courts }, { data: hours }, bookings, payments] = await Promise.all([
    supabase.from("courts").select("id, label, is_active").eq("club_id", clubId).order("assign_order"),
    supabase.from("opening_hours").select("weekday, opens_at, closes_at").eq("club_id", clubId),
    all((a, b) => supabase.from("bookings")
      .select("id, folio, court_id, starts_at, ends_at, status, payment_status, channel, price_cents, extras_cents, player_name, player_phone, class_id, created_at")
      .eq("club_id", clubId).gte("starts_at", start).lt("starts_at", end).neq("status", "hold").neq("status", "released").neq("status", "blocked")
      .order("starts_at").range(a, b)),
    all((a, b) => supabase.from("payments")
      .select("id, booking_id, kind, method, amount_cents, reason, created_at")
      .eq("club_id", clubId).gte("created_at", start).lt("created_at", end).order("created_at").range(a, b)),
  ]);
  const activeCourts = (courts ?? []).filter((c) => c.is_active);
  const label = new Map((courts ?? []).map((c) => [c.id, c.label]));

  // Pagos de las reservas del periodo (para saber cuánto falta por cobrar), aunque se hayan pagado antes o después.
  const paidByBooking = new Map<string, number>();
  const bookingPays = await all((a, b) => supabase.from("payments").select("booking_id, amount_cents, bookings!payments_booking_id_fkey!inner(starts_at)")
    .eq("club_id", clubId).gte("bookings.starts_at", start).lt("bookings.starts_at", end).range(a, b));
  for (const r of bookingPays) paidByBooking.set(r.booking_id, (paidByBooking.get(r.booking_id) ?? 0) + r.amount_cents);

  // Horas abiertas por día de la semana y matriz día × hora (horas-cancha disponibles y ocupadas).
  const openByWeekday = new Map<number, [number, number][]>();
  for (const h of hours ?? []) {
    const a = toH(h.opens_at);
    const b = toH(h.closes_at) <= a ? 24 : toH(h.closes_at);
    openByWeekday.set(h.weekday, [...(openByWeekday.get(h.weekday) ?? []), [a, b]]);
  }
  const heatOpen = new Map<string, number>();
  const heatUsed = new Map<string, number>();
  let openHours = 0;
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    for (const [a, b] of openByWeekday.get(wd) ?? []) {
      openHours += (b - a) * activeCourts.length;
      for (let h = Math.floor(a); h < Math.ceil(b); h++) {
        const span = Math.min(h + 1, b) - Math.max(h, a);
        heatOpen.set(`${wd}|${h}`, (heatOpen.get(`${wd}|${h}`) ?? 0) + span * activeCourts.length);
      }
    }
  }

  const t: Totals = {
    bookings: 0, hours: 0, openHours, occupancy: 0, rentCents: 0, equipmentCents: 0, collectedCents: 0, pendingCents: 0,
    cancelled: 0, noShow: 0, web: 0, reception: 0, classCents: 0, classSpots: 0, tournamentCents: 0, tournamentPairs: 0,
  };
  const byCourt = new Map<string, { bookings: number; hours: number; cents: number }>();
  const byDay = new Map<string, { bookings: number; hours: number; cents: number }>();
  for (const b of bookings) {
    if (b.status === "cancelled" || b.status === "expired" || b.status === "displaced") { if (b.status === "cancelled") t.cancelled++; continue; }
    if (!(OCCUPYING as string[]).includes(b.status)) continue;
    const dur = (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 3_600_000;
    t.bookings++;
    t.hours += dur;
    t.rentCents += b.price_cents - b.extras_cents;
    t.equipmentCents += b.extras_cents;
    t.pendingCents += Math.max(0, b.price_cents - (paidByBooking.get(b.id) ?? 0));
    if (b.status === "no_show") t.noShow++;
    if (b.channel === "web") t.web++; else t.reception++;
    const c = byCourt.get(b.court_id) ?? { bookings: 0, hours: 0, cents: 0 };
    byCourt.set(b.court_id, { bookings: c.bookings + 1, hours: c.hours + dur, cents: c.cents + b.price_cents });
    const day = partsIn(b.starts_at, timeZone).date;
    const dd = byDay.get(day) ?? { bookings: 0, hours: 0, cents: 0 };
    byDay.set(day, { bookings: dd.bookings + 1, hours: dd.hours + dur, cents: dd.cents + b.price_cents });
    for (let x = Date.parse(b.starts_at); x < Date.parse(b.ends_at); x += 30 * 60_000) {
      const p = partsIn(new Date(x).toISOString(), timeZone);
      const wd = new Date(`${p.date}T12:00:00Z`).getUTCDay();
      heatUsed.set(`${wd}|${p.hour}`, (heatUsed.get(`${wd}|${p.hour}`) ?? 0) + 0.5);
    }
  }
  t.occupancy = openHours ? t.hours / openHours : 0;
  t.collectedCents = payments.reduce((s, p) => s + p.amount_cents, 0);
  const byMethod = (Object.keys(METHOD) as (keyof typeof METHOD)[]).map((m) => ({
    method: METHOD[m], cents: payments.filter((p) => p.method === m).reduce((s, p) => s + p.amount_cents, 0),
  }));

  // Equipo rentado, clases y torneos (solo si el plan los incluye).
  let equipment: { name: string; quantity: number; cents: number }[] = [];
  let classes: { title: string; coach: string; date: string; spots: number; cents: number }[] = [];
  const tournaments: { name: string; date: string; category: string; pairs: number; paid: number; cents: number }[] = [];
  if (opts.plan !== "directa") {
    const [{ data: items }, { data: cls }] = await Promise.all([
      supabase.from("equipment_items").select("id, name").eq("club_id", clubId),
      supabase.from("classes").select("id, title, coach, price_cents").eq("club_id", clubId),
    ]);
    const itemName = new Map((items ?? []).map((i) => [i.id, i.name]));
    const eq = new Map<string, { quantity: number; cents: number }>();
    const rows = await all((a, b) => supabase.from("booking_equipment").select("item_id, quantity, unit_price_cents, bookings!booking_equipment_booking_id_fkey!inner(starts_at, status)")
      .eq("club_id", clubId).gte("bookings.starts_at", start).lt("bookings.starts_at", end).in("bookings.status", OCCUPYING).range(a, b));
    for (const r of rows) {
      const e = eq.get(r.item_id) ?? { quantity: 0, cents: 0 };
      eq.set(r.item_id, { quantity: e.quantity + r.quantity, cents: e.cents + r.quantity * r.unit_price_cents });
    }
    equipment = [...eq].map(([id, e]) => ({ name: itemName.get(id) ?? "Artículo", ...e })).sort((a, b) => b.cents - a.cents);

    const enr = await all((a, b) => supabase.from("class_enrollments").select("class_id, session_date, status")
      .eq("club_id", clubId).gte("session_date", period.from).lte("session_date", period.to).neq("status", "cancelled").range(a, b));
    const clsById = new Map((cls ?? []).map((c) => [c.id, c]));
    const cm = new Map<string, { title: string; coach: string; date: string; spots: number; cents: number }>();
    for (const e of enr) {
      const k = clsById.get(e.class_id);
      if (!k) continue;
      const key = `${e.class_id}|${e.session_date}`;
      const v = cm.get(key) ?? { title: k.title, coach: k.coach, date: e.session_date, spots: 0, cents: 0 };
      cm.set(key, { ...v, spots: v.spots + 1, cents: v.cents + k.price_cents });
    }
    classes = [...cm.values()].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    t.classSpots = classes.reduce((s, c) => s + c.spots, 0);
    t.classCents = classes.reduce((s, c) => s + c.cents, 0);

    if (opts.plan === "arena") {
      const { data: tours } = await supabase.from("tournaments").select("id, name, starts_on, entry_cents")
        .eq("club_id", clubId).gte("starts_on", period.from).lte("starts_on", period.to);
      if (tours?.length) {
        const [{ data: cats }, { data: entries }] = await Promise.all([
          supabase.from("tournament_categories").select("id, tournament_id, name").in("tournament_id", tours.map((x) => x.id)),
          supabase.from("tournament_entries").select("category_id, paid").eq("club_id", clubId),
        ]);
        for (const c of cats ?? []) {
          const tour = tours.find((x) => x.id === c.tournament_id)!;
          const es = (entries ?? []).filter((e) => e.category_id === c.id);
          const paid = es.filter((e) => e.paid).length;
          tournaments.push({ name: tour.name, date: tour.starts_on, category: c.name, pairs: es.length, paid, cents: paid * tour.entry_cents });
        }
        t.tournamentPairs = tournaments.reduce((s, x) => s + x.pairs, 0);
        t.tournamentCents = tournaments.reduce((s, x) => s + x.cents, 0);
      }
    }
  }

  const courtRows = activeCourts.map((c) => {
    const v = byCourt.get(c.id) ?? { bookings: 0, hours: 0, cents: 0 };
    const open = activeCourts.length ? openHours / activeCourts.length : 0;
    return { label: c.label, ...v, occupancy: open ? v.hours / open : 0 };
  });
  const heat = { open: heatOpen, used: heatUsed };

  const detail = opts.withDetail
    ? {
        bookings: bookings.map((b) => ({
          folio: b.folio ?? "", start: localDate(b.starts_at, timeZone), minutes: Math.round((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60_000),
          court: label.get(b.court_id) ?? "", player: b.player_name ?? "", phone: b.player_phone ?? "",
          channel: b.channel === "web" ? "Web" : "Recepción", status: STATUS[b.status] ?? b.status, payment: PAY[b.payment_status] ?? b.payment_status,
          rent: (b.price_cents - b.extras_cents) / 100, extras: b.extras_cents / 100, total: b.price_cents / 100,
          paid: (paidByBooking.get(b.id) ?? 0) / 100,
        })),
        payments: payments.map((p) => {
          const b = bookings.find((x) => x.id === p.booking_id);
          return {
            at: localDate(p.created_at, timeZone), folio: b?.folio ?? "", player: b?.player_name ?? "",
            kind: p.kind === "payment" ? "Pago" : p.kind === "undo" ? "Deshecho" : "Corrección",
            method: METHOD[p.method], amount: p.amount_cents / 100, reason: p.reason ?? "",
          };
        }),
      }
    : null;

  return { totals: t, byMethod, courts: courtRows, byDay, heat, equipment, classes, tournaments, detail };
}

/** Solo los totales: para comparar con el periodo anterior sin cargar el detalle. */
export async function loadTotals(clubId: string, timeZone: string, period: Period, plan: string) {
  return (await loadReport(clubId, timeZone, period, { withDetail: false, plan })).totals;
}

export type Report = Awaited<ReturnType<typeof loadReport>>;
export type { Supabase };

export const PRESETS = { mes: "Este mes", anterior: "Mes pasado", "30": "Últimos 30 días", anio: "Este año" } as const;
export type Preset = keyof typeof PRESETS;

/** Periodo pedido en la dirección: ?p=mes|anterior|30|anio o ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD (máximo un año). */
export function parsePeriod(sp: Record<string, string | string[] | undefined>, today: string): Period & { preset: Preset | null } {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const desde = one("desde"), hasta = one("hasta");
  if (desde && hasta && iso.test(desde) && iso.test(hasta) && !Number.isNaN(Date.parse(desde)) && !Number.isNaN(Date.parse(hasta))) {
    let from = desde <= hasta ? desde : hasta;
    const to = desde <= hasta ? hasta : desde;
    if (daysBetween(from, to) > 366) from = addDays(to, -365);
    return { from, to, preset: null };
  }
  const p = (one("p") ?? "mes") as Preset;
  const month = today.slice(0, 7);
  if (p === "anterior") {
    const d = new Date(`${month}-01T12:00:00Z`);
    d.setUTCDate(0);
    const last = d.toISOString().slice(0, 10);
    return { from: `${last.slice(0, 7)}-01`, to: last, preset: p };
  }
  if (p === "30") return { from: addDays(today, -29), to: today, preset: p };
  if (p === "anio") return { from: `${today.slice(0, 4)}-01-01`, to: today, preset: p };
  return { from: `${month}-01`, to: today, preset: "mes" };
}
