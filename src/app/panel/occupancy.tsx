import { createClient } from "@/lib/supabase/server";
import { zonedDayRange } from "@/lib/format";

// P62 · Ocupación de la semana: qué horas se llenan y cuáles quedan vacías.
const OCCUPYING = ["reserved", "confirmed", "in_review", "completed", "no_show"] as const;

export function weekOf(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(monday);
    x.setUTCDate(monday.getUTCDate() + i);
    return x.toISOString().slice(0, 10);
  });
}

export async function Occupancy({ clubId, timeZone, date }: { clubId: string; timeZone: string; date: string }) {
  const days = weekOf(date);
  const from = zonedDayRange(days[0], timeZone).start;
  const to = zonedDayRange(days[6], timeZone).end;
  const supabase = await createClient();
  const [{ data: courts }, { data: hours }, { data: bookings }] = await Promise.all([
    supabase.from("courts").select("id, label").eq("club_id", clubId).eq("is_active", true).order("assign_order"),
    supabase.from("opening_hours").select("weekday, opens_at, closes_at").eq("club_id", clubId),
    supabase.from("bookings").select("court_id, starts_at, ends_at").eq("club_id", clubId)
      .lt("starts_at", to).gt("ends_at", from).in("status", OCCUPYING),
  ]);

  const nCourts = courts?.length ?? 0;
  const toH = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;
  const openOn = (date: string) => (hours ?? []).filter((h) => h.weekday === new Date(`${date}T12:00:00Z`).getUTCDay());
  const isOpen = (date: string, h: number) =>
    openOn(date).some((o) => {
      const a = toH(o.opens_at);
      const b = toH(o.closes_at) <= a ? 24 : toH(o.closes_at);
      return h + 0.5 > a && h < b;
    });
  const all = (hours ?? []);
  const first = all.length ? Math.floor(Math.min(...all.map((h) => toH(h.opens_at)))) : 7;
  const last = all.length ? Math.ceil(Math.max(...all.map((h) => (toH(h.closes_at) <= toH(h.opens_at) ? 24 : toH(h.closes_at))))) : 23;
  const rows = Array.from({ length: last - first }, (_, i) => first + i);

  // Horas-cancha ocupadas por día y hora, en pasos de 30 minutos y en la zona del club.
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const used = new Map<string, number>();
  const perCourt = new Map<string, number>();
  for (const b of bookings ?? []) {
    for (let t = Date.parse(b.starts_at); t < Date.parse(b.ends_at); t += 30 * 60_000) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
      const key = `${p.year}-${p.month}-${p.day}|${Number(p.hour)}`;
      used.set(key, (used.get(key) ?? 0) + 0.5);
      perCourt.set(b.court_id, (perCourt.get(b.court_id) ?? 0) + 0.5);
    }
  }

  let openSlots = 0;
  let bookedSlots = 0;
  const cell = (d: string, h: number) => {
    if (!isOpen(d, h) || nCourts === 0) return null;
    const v = Math.min(1, (used.get(`${d}|${h}`) ?? 0) / nCourts);
    openSlots += nCourts;
    bookedSlots += v * nCourts;
    return v;
  };
  const grid = rows.map((h) => ({ h, cells: days.map((d) => cell(d, h)) }));
  const total = openSlots ? Math.round((bookedSlots / openSlots) * 100) : 0;
  const dayName = (d: string) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(new Date(`${d}T12:00:00Z`)).replace(".", "");
  const best = [...grid].flatMap((r) => r.cells.map((v, i) => ({ v: v ?? -1, d: days[i], h: r.h }))).filter((x) => x.v >= 0);
  const busiest = best.length ? best.reduce((a, b) => (b.v > a.v ? b : a)) : null;

  return (
    <div className="p-occ">
      <div className="p-stats">
        <div><small>Ocupación de la semana</small><b>{total}%</b><i><em style={{ width: `${total}%` }} /></i></div>
        <div><small>Horas reservadas</small><b>{bookedSlots % 1 ? bookedSlots.toFixed(1) : bookedSlots} h</b></div>
        <div><small>Horas disponibles</small><b>{openSlots} h</b></div>
        <div><small>Hora más llena</small><b className="capitalize">{busiest && busiest.v > 0 ? `${dayName(busiest.d)}, ${busiest.h}:00` : "—"}</b></div>
      </div>

      <div className="p-heat" style={{ gridTemplateColumns: `44px repeat(7, minmax(0, 1fr))` }} role="table" aria-label="Ocupación por día y hora">
        <span role="columnheader" />
        {days.map((d) => <span key={d} role="columnheader" className="hd capitalize">{dayName(d)}</span>)}
        {grid.map((r) => (
          <div key={r.h} role="row" className="contents">
            <span role="rowheader" className="hr">{String(r.h).padStart(2, "0")}:00</span>
            {r.cells.map((v, i) => (
              <span key={days[i]} role="cell" className={v === null ? "off" : "on"}
                style={v === null ? undefined : { background: `rgba(212,245,60,${0.06 + v * 0.84})`, color: v > 0.55 ? "#11160a" : "#cfd6d9" }}
                title={v === null ? "Cerrado" : `${Math.round(v * 100)}% ocupado`}>
                {v === null || v === 0 ? "" : `${Math.round(v * 100)}%`}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="p-muted mt-2 text-[13px]">Cada celda es la proporción de canchas reservadas en esa hora. Las grises son horas en que el club está cerrado.</p>

      <p className="mt-6 mb-2 font-bold">Por cancha</p>
      <ul className="p-rows">
        {(courts ?? []).map((c) => {
          const h = perCourt.get(c.id) ?? 0;
          const cap = openSlots / Math.max(1, nCourts);
          const pct = cap ? Math.round((h / cap) * 100) : 0;
          return (
            <li key={c.id}>
              <span>Cancha {c.label}</span>
              <b className="flex items-center gap-3"><i className="p-bar"><em style={{ width: `${pct}%` }} /></i>{pct}%</b>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
