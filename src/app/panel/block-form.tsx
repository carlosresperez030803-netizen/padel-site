"use client";

import { useState, useTransition } from "react";
import { blockCourt } from "./actions";

// P14 / P60: bloquear una cancha del día que se está viendo.
export function BlockForm({ courts, date, utcOffset }: {
  courts: { id: string; label: string }[];
  date: string;
  utcOffset: string; // «-06:00»: las horas que escribe recepción son del club
}) {
  const [open, setOpen] = useState(false);
  const [courtId, setCourtId] = useState(courts[0]?.id ?? "");
  const [from, setFrom] = useState("18:00");
  const [to, setTo] = useState("22:00");
  const [reason, setReason] = useState("");
  const [displace, setDisplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return <button type="button" className="mp" onClick={() => setOpen(true)}>Bloquear cancha</button>;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // «24:00» cierra al final del día.
    const end = to === "24:00" ? `${nextDay(date)}T00:00:00${utcOffset}` : `${date}T${to}:00${utcOffset}`;
    start(async () => {
      const r = await blockCourt({ courtId, startsAt: `${date}T${from}:00${utcOffset}`, endsAt: end, reason, displace });
      if (r.ok) {
        setOpen(false);
        setReason("");
        setDisplace(false);
      } else setError(r.error);
    });
  }

  return (
    <form onSubmit={submit} className="p-sheet mb-4 grid gap-2">
      <p className="font-bold">Bloquear cancha</p>
      <div className="flex flex-wrap gap-2">
        <label className="grid gap-1 text-sm"><span className="p-muted">Cancha</span>
          <select value={courtId} onChange={(e) => setCourtId(e.target.value)} className="p-in">
            {courts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm"><span className="p-muted">Desde</span>
          <input type="time" step={1800} required value={from} onChange={(e) => setFrom(e.target.value)} className="p-in" />
        </label>
        <label className="grid gap-1 text-sm"><span className="p-muted">Hasta</span>
          <input type="time" step={1800} required value={to} onChange={(e) => setTo(e.target.value)} className="p-in" />
        </label>
      </div>
      <label className="grid gap-1 text-sm"><span className="p-muted">Motivo</span>
        <input required minLength={3} maxLength={300} value={reason} placeholder="Lluvia, mantenimiento, evento…"
          onChange={(e) => setReason(e.target.value)} className="p-in" />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={displace} onChange={(e) => setDisplace(e.target.checked)} className="mt-1 h-4 w-4 accent-[#d4f53c]" />
        <span>Desplazar las reservas de ese horario (cierre por lluvia). Quedan «Desplazadas» con su folio y pagos; no se cancela ni se avisa nada solo.</span>
      </label>
      {error && <p role="alert" className="rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="p-cta flex-1">{pending ? "Bloqueando…" : "Bloquear"}</button>
        <button type="button" className="mp" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </form>
  );
}

function nextDay(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
