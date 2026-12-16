import Link from "next/link";
import { money } from "@/lib/format";
import { loadReport, loadTotals, parsePeriod, previousPeriod, PRESETS, WEEKDAYS, type Preset, type Totals } from "@/lib/reports";

// Reportes de ocupación e ingresos: periodo, comparación con el periodo anterior y descarga en Excel.

const pct = (x: number) => `${Math.round(x * 100)}%`;
const hrs = (x: number) => `${Number.isInteger(x) ? x : x.toFixed(1)} h`;
const fmtDay = (d: string) => new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

function Delta({ now, before, invert = false }: { now: number; before: number; invert?: boolean }) {
  if (!before && !now) return null;
  if (!before) return <small className="p-rep-d up">nuevo</small>;
  const d = (now - before) / before;
  if (Math.abs(d) < 0.005) return <small className="p-rep-d">igual</small>;
  const good = invert ? d < 0 : d > 0;
  return <small className={`p-rep-d ${good ? "up" : "down"}`}>{d > 0 ? "▲" : "▼"} {Math.abs(Math.round(d * 100))}%</small>;
}

export async function Reports({ clubId, timeZone, plan, sp, today }: {
  clubId: string; timeZone: string; plan: "directa" | "club" | "arena";
  sp: Record<string, string | string[] | undefined>; today: string;
}) {
  const period = parsePeriod(sp, today);
  const prev = previousPeriod(period);
  const [r, before] = await Promise.all([
    loadReport(clubId, timeZone, period, { withDetail: false, plan }),
    loadTotals(clubId, timeZone, prev, plan),
  ]);
  const t = r.totals;
  const income = (x: Totals) => x.rentCents + x.equipmentCents + x.classCents + x.tournamentCents;
  const qs = new URLSearchParams({ desde: period.from, hasta: period.to }).toString();

  // Matriz día × hora: solo las horas en que el club abre.
  const hoursUsed = [...r.heat.open.keys()].map((k) => Number(k.split("|")[1]));
  const first = hoursUsed.length ? Math.min(...hoursUsed) : 7;
  const last = hoursUsed.length ? Math.max(...hoursUsed) : 22;
  const rows = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const order = [1, 2, 3, 4, 5, 6, 0];

  return (
    <div className="p-rep">
      <form className="p-rep-bar" method="get" action="/panel">
        <input type="hidden" name="t" value="reportes" />
        <nav className="p-rep-presets" aria-label="Periodo">
          {(Object.keys(PRESETS) as Preset[]).map((p) => (
            <Link key={p} href={`/panel?t=reportes&p=${p}`} aria-current={period.preset === p ? "true" : undefined} className="p-rep-chip">{PRESETS[p]}</Link>
          ))}
        </nav>
        <div className="p-rep-range">
          <label><span>Desde</span><input type="date" name="desde" defaultValue={period.from} className="p-in" max={today} /></label>
          <label><span>Hasta</span><input type="date" name="hasta" defaultValue={period.to} className="p-in" max={today} /></label>
          <button className="mp">Ver</button>
        </div>
        <a href={`/panel/reportes/excel?${qs}`} className="p-cta p-rep-xls" download>Descargar Excel</a>
      </form>

      <p className="p-muted text-sm">
        Del {fmtDay(period.from)} al {fmtDay(period.to)}. Las flechas comparan con los {Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1} días anteriores ({fmtDay(prev.from)} al {fmtDay(prev.to)}).
      </p>

      <section className="p-rep-kpis" aria-label="Resumen">
        <div className="p-rep-kpi lead"><span>Ingresos del periodo</span><b>{money(income(t))}</b><Delta now={income(t)} before={income(before)} /><small>Rentas, equipo{plan !== "directa" ? ", clases" : ""}{plan === "arena" ? " y torneos" : ""}</small></div>
        <div className="p-rep-kpi"><span>Cobrado</span><b>{money(t.collectedCents)}</b><Delta now={t.collectedCents} before={before.collectedCents} /><small>Pagos registrados en caja</small></div>
        <div className="p-rep-kpi"><span>Ocupación</span><b>{pct(t.occupancy)}</b><Delta now={t.occupancy} before={before.occupancy} /><small>{hrs(t.hours)} de {hrs(t.openHours)} abiertas</small></div>
        <div className="p-rep-kpi"><span>Reservas</span><b>{t.bookings}</b><Delta now={t.bookings} before={before.bookings} /><small>{t.bookings ? pct(t.web / t.bookings) : "0%"} por la web</small></div>
        <div className="p-rep-kpi"><span>Por cobrar</span><b>{money(t.pendingCents)}</b><small>De las reservas del periodo</small></div>
        <div className="p-rep-kpi"><span>Cancelaciones</span><b>{t.cancelled}</b><Delta now={t.cancelled} before={before.cancelled} invert /><small>{t.noShow} no llegaron</small></div>
      </section>

      <div className="p-rep-grid">
        <section className="p-rep-card">
          <h2>Por cancha</h2>
          <ul className="p-rep-bars">
            {r.courts.map((c) => (
              <li key={c.label}>
                <span className="lbl">Cancha {c.label}</span>
                <span className="bar"><i style={{ width: `${Math.max(1, Math.min(100, c.occupancy * 100))}%` }} /></span>
                <span className="val">{pct(c.occupancy)} · {c.bookings} reservas · {money(c.cents)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="p-rep-card">
          <h2>Cobrado por forma de pago</h2>
          <ul className="p-rep-list">
            {r.byMethod.map((m) => <li key={m.method}><span>{m.method}</span><b>{money(m.cents)}</b></li>)}
            <li className="tot"><span>Total</span><b>{money(t.collectedCents)}</b></li>
          </ul>
          {plan !== "directa" && (
            <>
              <h2 className="mt-5">Otros ingresos</h2>
              <ul className="p-rep-list">
                <li><span>Equipo rentado</span><b>{money(t.equipmentCents)}</b></li>
                <li><span>Clases · {t.classSpots} lugares</span><b>{money(t.classCents)}</b></li>
                {plan === "arena" && <li><span>Torneos · {t.tournamentPairs} parejas</span><b>{money(t.tournamentCents)}</b></li>}
              </ul>
            </>
          )}
        </section>
      </div>

      <section className="p-rep-card">
        <h2>Qué horas se llenan</h2>
        <p className="p-muted text-sm">Porcentaje de canchas ocupadas en cada hora, sumando todo el periodo.</p>
        <div className="p-rep-heat" role="table" aria-label="Ocupación por día y hora">
          <div role="row" className="hd"><span role="columnheader" />{order.map((d) => <span role="columnheader" key={d}>{WEEKDAYS[d].slice(0, 3)}</span>)}</div>
          {rows.map((h) => (
            <div role="row" key={h}>
              <span role="rowheader">{String(h).padStart(2, "0")}:00</span>
              {order.map((d) => {
                const open = r.heat.open.get(`${d}|${h}`) ?? 0;
                const v = open ? (r.heat.used.get(`${d}|${h}`) ?? 0) / open : null;
                return <span role="cell" key={d} className={v === null ? "off" : v >= 0.45 ? "hi" : undefined} style={v === null ? undefined : { ["--v" as string]: Math.min(1, v) }} title={v === null ? "Cerrado" : pct(v)}>{v === null ? "" : pct(v)}</span>;
              })}
            </div>
          ))}
        </div>
      </section>

      {plan !== "directa" && r.equipment.length > 0 && (
        <section className="p-rep-card">
          <h2>Equipo más rentado</h2>
          <ul className="p-rep-list">{r.equipment.map((e) => <li key={e.name}><span>{e.name} × {e.quantity}</span><b>{money(e.cents)}</b></li>)}</ul>
        </section>
      )}
    </div>
  );
}
