"use client";

import { useEffect, useState } from "react";
import { timeIn } from "@/lib/format";
import { BookingSheet, type Payment } from "./booking-sheet";
import { BlockSheet } from "./block-sheet";

export type AgendaBooking = {
  id: string;
  court_id: string;
  folio: string | null;
  status: string;
  payment_status: string;
  starts_at: string;
  ends_at: string;
  player_name: string | null;
  player_phone: string | null;
  price_cents: number;
  deposit_cents: number | null;
  deposit_due_at: string | null;
  hold_expires_at: string | null;
  channel: "web" | "reception";
  created_at: string;
  status_reason: string | null;
  payments: Payment[];
};

const PX = 52; // alto de una hora, como en la maqueta

export function AgendaGrid({ aside, courts, bookings, timeZone, dayStart, dayEnd, opens, closes, fullDayHref, currentUserId, undoSeconds }: {
  aside: React.ReactNode;
  courts: { id: string; label: string; is_active: boolean }[];
  bookings: AgendaBooking[];
  timeZone: string;
  dayStart: string;
  dayEnd: string;
  opens: number;
  closes: number;
  fullDayHref: string | null;
  currentUserId: string;
  undoSeconds: number;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  // El reloj se lee solo en el navegador.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => { clearInterval(id); clearTimeout(first); };
  }, []);

  const hourOf = (iso: string) => {
    const [h, m] = timeIn(iso, timeZone).split(":").map(Number);
    return h + m / 60;
  };
  const hours = Array.from({ length: closes - opens + 1 }, (_, i) => opens + i);
  const visible = bookings.filter(
    (b) => b.status !== "hold" || (now > 0 && b.hold_expires_at !== null && new Date(b.hold_expires_at).getTime() > now),
  );
  const current = visible.find((b) => b.id === selected) ?? null;

  return (
    <div className="p-agenda">
      <div className="min-w-0">
      <div className="agw" style={{ gridTemplateColumns: `40px repeat(${courts.length}, minmax(0, 1fr))` }}>
        <div className="agh">
          {hours.map((h) => (
            <span key={h} style={{ top: (h - opens) * PX }}>{String(h).padStart(2, "0")}:00</span>
          ))}
        </div>
        {courts.map((c) => (
          <div key={c.id} className={c.is_active ? "" : "mt"}>
            <div className="agt">{c.label}</div>
            <div className="agb" style={{ height: (closes - opens) * PX }}>
              {!c.is_active && <span className="mtx">Mantenimiento</span>}
              {visible
                .filter((b) => b.court_id === c.id)
                .map((b) => {
                  // Un bloqueo puede empezar antes o terminar después del día visible.
                  const s = Math.max(opens, Date.parse(b.starts_at) < Date.parse(dayStart) ? 0 : hourOf(b.starts_at));
                  const e = Math.min(closes, Date.parse(b.ends_at) > Date.parse(dayEnd) ? 24 : hourOf(b.ends_at) || 24);
                  if (e <= s) return null;
                  const mins = Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60_000);
                  const left = b.hold_expires_at && now > 0 ? Math.max(0, Math.floor((new Date(b.hold_expires_at).getTime() - now) / 1000)) : 0;
                  const isNew = b.channel === "web" && now > 0 && now - new Date(b.created_at).getTime() < 60 * 60_000;
                  const kind =
                    b.status === "blocked" ? "bloqueo"
                      : b.status === "displaced" ? "desplazada"
                      : b.status === "hold" ? "retencion"
                      : b.status === "in_review" ? "revision"
                      : b.status === "reserved" ? "apartada"
                      : isNew ? "nueva" : "";
                  const tag =
                    b.status === "blocked" ? "CERRADA"
                      : b.status === "displaced" ? "DESPLAZADA"
                      : b.status === "hold" ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
                      : b.status === "in_review" ? "REVISIÓN"
                      : b.status === "reserved" ? "ANTICIPO"
                      : isNew ? "NUEVA" : null;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelected(b.status === "hold" ? null : b.id)}
                      className={`blk ${kind} ${selected === b.id ? "sel" : ""}`}
                      style={{ top: (s - opens) * PX, height: Math.max(18, (e - s) * PX - 3) }}
                      aria-label={b.status === "blocked" ? `Cancha cerrada: ${b.status_reason}` : b.status === "hold" ? `En retención, ${timeIn(b.starts_at, timeZone)}` : `${b.player_name}, ${timeIn(b.starts_at, timeZone)}`}
                    >
                      <b>{b.status === "hold" ? "Retenida" : b.status === "blocked" ? b.status_reason : b.player_name?.split(" ")[0]}</b>
                      {b.status !== "blocked" && <small>{timeIn(b.starts_at, timeZone)}·{mins}&apos;</small>}
                      {tag && <em>{tag}</em>}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
      {fullDayHref && <a href={fullDayHref} className="mt-2 inline-block text-sm text-[#d4f53c] underline">Ver desde la apertura</a>}
      <p className="p-muted mt-3 text-[13px]">
        Toca una reserva para cobrar o cancelar, y una cancha cerrada para reabrirla. <span className="text-[#e0b84a]">ANTICIPO</span>: esperando anticipo ·{" "}
        <span className="text-[#d4f53c]">NUEVA</span>: llegó por la web en la última hora · Retenida: alguien está capturando.
      </p>

      {current && <div className="h-80 lg:hidden" aria-hidden="true" />}
      </div>

      {/* Celular y iPad: avisos arriba y ficha flotante abajo. PC: columna derecha. */}
      <div className="p-agenda-side">
      {current && (
        <div className="p-sheet-wrap">
          <div className="mx-auto max-w-3xl">
            {current.status === "blocked" ? (
              <BlockSheet key={current.id} block={current} timeZone={timeZone} onClose={() => setSelected(null)} />
            ) : (
            <BookingSheet
              key={current.id}
              booking={current}
              timeZone={timeZone}
              now={now}
              currentUserId={currentUserId}
              undoSeconds={undoSeconds}
              onClose={() => setSelected(null)}
            />
            )}
          </div>
        </div>
      )}
      {aside}
      </div>
    </div>
  );
}
