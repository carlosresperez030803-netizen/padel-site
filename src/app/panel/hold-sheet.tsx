"use client";

import { useState, useTransition } from "react";
import { timeIn } from "@/lib/format";
import { receptionRelease } from "./reception-actions";

/** Una cancha retenida (por la web o por recepción) siempre se puede soltar desde el panel. */
export function HoldSheet({ hold, courtLabel, timeZone, secondsLeft, onClose, onRetake }: {
  hold: { id: string; starts_at: string; ends_at: string; channel: "web" | "reception" };
  courtLabel: string;
  timeZone: string;
  secondsLeft: number;
  onClose: () => void;
  onRetake: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const release = (then: () => void) => start(async () => {
    const r = await receptionRelease({ holdId: hold.id });
    if (r.ok) then(); else setError(r.error);
  });
  const mins = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;
  return (
    <section className="p-sheet shadow-[0_-20px_40px_-20px_rgba(0,0,0,.8)]" aria-label="Cancha retenida">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="p-kick">{hold.channel === "web" ? "Alguien está reservando por la web" : "Apartada desde el panel"}</p>
          <p className="text-lg font-bold">Cancha {courtLabel} · {timeIn(hold.starts_at, timeZone)} a {timeIn(hold.ends_at, timeZone)}</p>
          <p className="p-muted text-sm">Se libera sola en {mins} si nadie termina la reserva.</p>
        </div>
        <button type="button" onClick={onClose} className="mp" aria-label="Cerrar">✕</button>
      </div>
      {hold.channel === "web" && <p className="p-muted mt-2 text-sm">Si la sueltas, quien está reservando en la web verá que la cancha se liberó.</p>}
      {error && <p role="alert" className="mt-2 rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={pending} className="p-cta" onClick={() => release(onRetake)}>
          {pending ? "Liberando…" : "Liberar y apartar para alguien"}
        </button>
        <button type="button" disabled={pending} className="mp" onClick={() => release(onClose)}>Solo liberar la cancha</button>
      </div>
    </section>
  );
}
