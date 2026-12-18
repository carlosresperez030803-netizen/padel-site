"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { money, timeIn } from "@/lib/format";
import { getSlots, type Slot } from "../actions";
import { playerLogin, playerLogout, rescheduleBooking } from "./actions";

export type MyBooking = {
  id: string; folio: string; startsAt: string; endsAt: string; court: string; status: string; payment: string;
  priceCents: number; paidCents: number; canChange: boolean; note: string | null; name: string | null; upcoming: boolean;
};
type Day = { date: string; weekday: string; day: number; month: string; long: string };

const STATUS: Record<string, string> = {
  reserved: "Apartada, falta anticipo", confirmed: "Confirmada", in_review: "En revisión", completed: "Jugada",
  no_show: "No asististe", cancelled: "Cancelada", expired: "Venció el apartado",
};

export function LoginForm({ slug }: { slug: string }) {
  const [state, run, pending] = useActionState(playerLogin, null);
  return (
    <form action={run} className="pl-fixed">
      <input type="hidden" name="slug" value={slug} />
      <label className="pl-field"><span>Folio</span><input name="folio" defaultValue={state?.folio} key={`f${state?.folio}`} required minLength={4} maxLength={12} autoCapitalize="characters" placeholder="Por ejemplo 8FKZ2M" /></label>
      <label className="pl-field"><span>Celular</span><input name="phone" defaultValue={state?.phone} key={`p${state?.phone}`} required inputMode="tel" autoComplete="tel" placeholder="999 123 4567" /></label>
      {state?.error && <p role="alert" className="pl-alert">{state.error}</p>}
      <button className="pl-cta w-full" disabled={pending}>{pending ? "Buscando…" : "Ver mis reservas"}</button>
    </form>
  );
}

export function MyBookingsList({ slug, venueId, timeZone, bookings, days, phone }: {
  slug: string; venueId: string; timeZone: string; bookings: MyBooking[]; days: Day[]; phone: string;
}) {
  const [pending, start] = useTransition();
  const next = bookings.filter((b) => b.upcoming).reverse();
  const past = bookings.filter((b) => !next.includes(b)).slice(0, 10);
  const dayFmt = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="pl-my">
      <p className="pl-muted">Reservas del celular terminado en {phone.slice(-4)}. <button type="button" className="pl-link" disabled={pending} onClick={() => start(() => playerLogout(slug))}>Salir</button></p>
      <h2 className="pl-my-h">Próximas</h2>
      {next.length === 0 && <p className="pl-muted">No tienes reservas próximas.</p>}
      {next.map((b) => <BookingCard key={b.id} b={b} slug={slug} venueId={venueId} timeZone={timeZone} days={days} dayFmt={dayFmt} />)}
      {past.length > 0 && <details className="pl-my-fold">
        <summary className="pl-my-h">Anteriores ({past.length})<small>Se quitan de aquí una semana después</small></summary>
        <ul className="pl-my-past">
          {past.map((b) => (
            <li key={b.id}><span>{dayFmt.format(new Date(b.startsAt))} · {timeIn(b.startsAt, timeZone)} · cancha {b.court}</span><small>{STATUS[b.status] ?? b.status}</small></li>
          ))}
        </ul>
      </details>}
    </div>
  );
}

function BookingCard({ b, slug, venueId, timeZone, days, dayFmt }: {
  b: MyBooking; slug: string; venueId: string; timeZone: string; days: Day[]; dayFmt: Intl.DateTimeFormat;
}) {
  const minutes = Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(days[0]?.date ?? "");
  const [loaded, setLoaded] = useState<{ key: string; slots: Slot[] } | null>(null);
  const [pick, setPick] = useState<Slot | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const key = `${date}|${minutes}`;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    getSlots({ venueId, date, duration: minutes }).then((r) => {
      if (alive) setLoaded({ key, slots: r.ok ? r.data.filter((s) => s.freeCourts > 0 && s.priceCents !== null && s.startsAt !== b.startsAt) : [] });
    });
    return () => { alive = false; };
  }, [open, venueId, date, minutes, key, b.startsAt]);
  const slots = loaded?.key === key ? loaded.slots : null;

  const balance = Math.max(0, b.priceCents - b.paidCents);
  return (
    <article className="pl-my-card">
      <header>
        <div>
          <b>{dayFmt.format(new Date(b.startsAt))}</b>
          <span>{timeIn(b.startsAt, timeZone)} a {timeIn(b.endsAt, timeZone)} · cancha {b.court} · folio {b.folio}</span>
        </div>
        <em>{STATUS[b.status] ?? b.status}</em>
      </header>
      <p className="pl-my-money"><span>Total {money(b.priceCents)}</span><span>Pagado {money(b.paidCents)}</span><span>Saldo {money(balance)}</span></p>
      {result && <p role={result.ok ? "status" : "alert"} className={result.ok ? "pl-done" : "pl-alert"}>{result.text}</p>}
      {b.canChange ? (
        !open ? <button type="button" className="pl-cta pl-my-btn" onClick={() => { setOpen(true); setResult(null); }}>Cambiar horario</button> : (
          <div className="pl-my-change">
            <p className="pl-muted">Elige el nuevo horario ({minutes} min). Lo que ya pagaste se pasa a la nueva hora y el precio se ajusta a su tarifa. Solo puedes cambiar una vez.</p>
            <div className="pl-chips" role="group" aria-label="Día">
              {days.map((d) => <button key={d.date} type="button" aria-pressed={d.date === date} onClick={() => { setDate(d.date); setPick(null); }}>{d.weekday} {d.day}</button>)}
            </div>
            {slots === null ? <p className="pl-muted">Buscando horarios…</p> : slots.length === 0 ? <p className="pl-muted">Ese día no hay horarios libres.</p> : (
              <div className="pl-chips" role="group" aria-label="Hora">
                {slots.map((s) => <button key={s.startsAt} type="button" aria-pressed={pick?.startsAt === s.startsAt} onClick={() => setPick(s)}>{timeIn(s.startsAt, timeZone)}</button>)}
              </div>
            )}
            <div className="pl-my-actions">
              <button type="button" className="pl-cta" disabled={!pick || pending} onClick={() => pick && start(async () => {
                const r = await rescheduleBooking({ slug, bookingId: b.id, startsAt: pick.startsAt });
                setResult(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
                if (r.ok) setOpen(false);
              })}>
                {pending ? "Cambiando…" : pick ? `Cambiar a las ${timeIn(pick.startsAt, timeZone)} · ${money(pick.priceCents ?? 0)}` : "Elige una hora"}
              </button>
              <button type="button" className="pl-link" onClick={() => setOpen(false)}>Cancelar</button>
            </div>
          </div>
        )
      ) : b.note ? <p className="pl-muted">{b.note}</p> : null}
    </article>
  );
}
