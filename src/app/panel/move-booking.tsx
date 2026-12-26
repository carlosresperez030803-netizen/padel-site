"use client";

import { useState, useTransition } from "react";
import { timeIn } from "@/lib/format";
import { moveBooking } from "./actions";

export type MoveOptions = { courts: { id: string; label: string }[]; granularity: number; opens: number; closes: number };

const localDate = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/** Cambiar la hora o la cancha de una reserva. El precio se ajusta a la tarifa del nuevo horario. */
export function MoveBooking({ bookingId, courtId, startsAt, timeZone, options, onMoved }: {
  bookingId: string; courtId: string; startsAt: string; timeZone: string; options: MoveOptions; onMoved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(localDate(startsAt, timeZone));
  const [time, setTime] = useState(timeIn(startsAt, timeZone));
  const [court, setCourt] = useState(courtId);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const times: string[] = [];
  for (let m = options.opens * 60; m < options.closes * 60; m += options.granularity) {
    times.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  if (!times.includes(time)) times.unshift(time);

  if (!open) {
    return <button type="button" className="mp mt-3 w-full" onClick={() => setOpen(true)}>Cambiar hora o cancha</button>;
  }
  return (
    <form className="p-notify mt-3 grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      setError(null);
      start(async () => {
        const r = await moveBooking({ bookingId, courtId: court, date, time, timeZone });
        if (r.ok) { setOpen(false); onMoved(); } else setError(r.error);
      });
    }}>
      <p className="font-bold">Mover la reserva</p>
      <div className="grid grid-cols-[1.5fr_1fr_1fr] gap-2">
        <label className="grid gap-1 text-xs"><span className="p-muted">Día</span>
          <input className="p-in" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <label className="grid gap-1 text-xs"><span className="p-muted">Hora</span>
          <select className="p-in" value={time} onChange={(e) => setTime(e.target.value)}>{times.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="grid gap-1 text-xs"><span className="p-muted">Cancha</span>
          <select className="p-in" value={court} onChange={(e) => setCourt(e.target.value)}>
            {options.courts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select></label>
      </div>
      <p className="p-muted text-xs">Conserva la duración y los pagos. Si la nueva hora tiene otra tarifa, el total se ajusta. Avísale al jugador del cambio.</p>
      {error && <p role="alert" className="rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
      <div className="flex gap-2">
        <button className="p-cta flex-1" disabled={pending}>{pending ? "Moviendo…" : "Mover reserva"}</button>
        <button type="button" className="mp" onClick={() => setOpen(false)}>No mover</button>
      </div>
    </form>
  );
}
