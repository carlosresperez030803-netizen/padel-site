"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { money, timeIn } from "@/lib/format";
import { waLink } from "@/lib/whatsapp";
import { receptionHold, receptionRelease, receptionRetry, receptionSubmit, type ReceptionHold } from "./reception-actions";

export type Draft = { courtId: string; courtLabel: string; startsAt: string };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** P66 · Reserva por teléfono o mostrador. Se aparta la cancha con contador y se capturan los datos. */
export function NewBookingSheet({ draft, venueId, durations, timeZone, clubName, onClose }: {
  draft: Draft;
  venueId: string;
  durations: number[];
  timeZone: string;
  clubName: string;
  onClose: () => void;
}) {
  const [duration, setDuration] = useState(durations.includes(90) ? 90 : durations[0]);
  const [hold, setHold] = useState<ReceptionHold | null>(null);
  const [left, setLeft] = useState(0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState<{ folio: string; url: string; phone: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const retried = useRef(false);
  const holdRef = useRef<ReceptionHold | null>(null);
  useEffect(() => { holdRef.current = hold; }, [hold]);
  const doneRef = useRef(false);
  useEffect(() => { doneRef.current = Boolean(done); }, [done]);
  // Si la ficha se cierra de cualquier forma (otro clic en la agenda, cambio de día), la cancha no queda retenida.
  useEffect(() => () => {
    const h = holdRef.current;
    if (h && !doneRef.current) void receptionRelease({ holdId: h.holdId });
  }, []);

  const end = timeIn(new Date(Date.parse(draft.startsAt) + duration * 60_000).toISOString(), timeZone);

  // Contador y un reintento al vencer (P45, P74), igual que en la web.
  useEffect(() => {
    if (!hold || done) return;
    if (left > 0) {
      const t = setTimeout(() => setLeft((s) => s - 1), 1000);
      return () => clearTimeout(t);
    }
    if (retried.current) return;
    retried.current = true;
    void receptionRetry({ holdId: hold.holdId, holdToken: hold.holdToken }).then((r) => {
      if (r.ok) setLeft(r.data.secondsLeft);
      else { setHold(null); setError(r.error); }
    });
  }, [hold, left, done]);

  function take() {
    setError(null);
    retried.current = false;
    start(async () => {
      const r = await receptionHold({ venueId, courtId: draft.courtId, startsAt: draft.startsAt, duration });
      if (r.ok) { setHold(r.data); setLeft(r.data.secondsLeft); } else setError(r.error);
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!hold) return;
    setError(null);
    start(async () => {
      const r = await receptionSubmit({ holdId: hold.holdId, holdToken: hold.holdToken, name, phone });
      if (r.ok) setDone({ folio: r.data.folio, url: `${window.location.origin}/f/${r.data.publicToken}`, phone: r.data.phone });
      else if (/liberó|ya no está apartada/.test(r.error)) { setHold(null); setError(r.error); }
      else setError(r.error);
    });
  }

  function close() {
    onClose(); // Al desmontarse, la ficha suelta su retención.
  }

  const when = `${timeIn(draft.startsAt, timeZone)} a ${end}`;

  return (
    <section className="p-sheet p-new" aria-label="Nueva reserva">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="p-kick">{done ? "Reserva guardada" : "Nueva reserva por teléfono o mostrador"}</p>
          <p className="text-lg font-bold">Cancha {hold?.courtLabel ?? draft.courtLabel} · {when}</p>
        </div>
        <button type="button" onClick={done ? onClose : close} className="mp" aria-label="Cerrar">✕</button>
      </div>

      {done ? (
        <div className="mt-3 grid gap-2">
          <p className="text-sm">Folio <b className="font-mono text-base text-[#d4f53c]">{done.folio}</b>. Mándale el enlace al jugador: ahí ve cómo pagar el anticipo.</p>
          <a className="p-cta grid place-items-center" target="_blank" rel="noreferrer"
            href={waLink(done.phone, `Hola ${name.split(" ")[0]}, tu reserva en ${clubName} quedó apartada: cancha ${hold?.courtLabel}, ${when}. Folio ${done.folio}. Aquí ves el pago del anticipo y el estado: ${done.url}`)}>
            Enviar folio por WhatsApp
          </a>
          <button type="button" className="mp" onClick={onClose}>Listo</button>
        </div>
      ) : !hold ? (
        <div className="mt-3 grid gap-3">
          <div className="p-seg" role="group" aria-label="Duración">
            {durations.map((m) => (
              <button key={m} type="button" aria-pressed={duration === m} onClick={() => setDuration(m)}>{m} min</button>
            ))}
          </div>
          <button type="button" className="p-cta" disabled={pending} onClick={take}>
            {pending ? "Apartando…" : `Apartar cancha ${draft.courtLabel} de ${when}`}
          </button>
          <p className="p-muted text-xs">Al apartar, la cancha queda retenida mientras capturas los datos. Nadie más puede tomarla en la web.</p>
        </div>
      ) : (
        <form onSubmit={save} className="mt-3 grid gap-3">
          <p className="text-sm">Te la guardamos <b className="font-mono text-[#d4f53c]">{mmss(left)}</b> · {money(hold.priceCents)}</p>
          <label className="grid gap-1 text-sm font-bold">Nombre del jugador
            <input className="p-in font-normal" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="grid gap-1 text-sm font-bold">WhatsApp
            <input className="p-in font-normal" required inputMode="tel" placeholder="999 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <button className="p-cta" disabled={pending}>{pending ? "Guardando…" : "Guardar reserva"}</button>
        </form>
      )}
      {error && <p role="alert" className="mt-2 rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
    </section>
  );
}
