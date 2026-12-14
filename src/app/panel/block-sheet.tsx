"use client";

import { useState, useTransition } from "react";
import { dateTimeIn } from "@/lib/format";
import { unblockCourt } from "./actions";

// P78: reabrir es manual. Las desplazadas se confirman después, una por una.
export function BlockSheet({ block, timeZone, onClose }: {
  block: { id: string; starts_at: string; ends_at: string; status_reason: string | null };
  timeZone: string;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="p-sheet shadow-[0_-20px_40px_-20px_rgba(0,0,0,.8)]" aria-label="Cancha cerrada">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold">Cancha cerrada · {block.status_reason}</p>
          <p className="p-muted text-sm">Del {dateTimeIn(block.starts_at, timeZone)} al {dateTimeIn(block.ends_at, timeZone)}</p>
        </div>
        <button type="button" onClick={onClose} className="mp" aria-label="Cerrar">✕</button>
      </div>
      <p className="p-muted mt-2 text-sm">Al reabrir, las reservas desplazadas no vuelven solas: confírmalas desde su ficha.</p>
      {error && <p role="alert" className="mt-2 rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
      <button type="button" disabled={pending} className="p-cta mt-3 w-full"
        onClick={() => start(async () => {
          const r = await unblockCourt({ blockId: block.id });
          if (r.ok) onClose(); else setError(r.error);
        })}>
        {pending ? "Reabriendo…" : "Reabrir cancha"}
      </button>
    </section>
  );
}
