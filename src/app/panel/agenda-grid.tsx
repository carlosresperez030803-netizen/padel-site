"use client";

import { useEffect, useRef, useState } from "react";
import { timeIn } from "@/lib/format";
import { useRoving } from "@/lib/use-roving";
import { BookingSheet, type Payment } from "./booking-sheet";
import { BlockSheet } from "./block-sheet";
import { HoldSheet } from "./hold-sheet";
import { NewBookingSheet, type Draft } from "./new-booking-sheet";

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
  extras_cents?: number;
  deposit_cents: number | null;
  deposit_due_at: string | null;
  hold_expires_at: string | null;
  channel: "web" | "reception";
  created_at: string;
  status_reason: string | null;
  payments: Payment[];
};

const PX = 52; // alto de una hora, como en la maqueta

export function AgendaGrid({ isToday, aside, reception, courts, bookings, timeZone, dayStart, dayEnd, opens, closes, fullDayHref, currentUserId, undoSeconds }: {
  isToday: boolean;
  aside: React.ReactNode;
  reception: { venueId: string; durations: number[]; granularity: number; utcOffset: string; date: string; clubName: string };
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
  const [draft, setDraft] = useState<Draft | null>(null);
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
  const gridRef = useRoving<HTMLDivElement>({ selector: ".ag-slot, .blk", spatial: true });
  const sideRef = useRef<HTMLDivElement>(null);
  // Para devolver el foco al cerrar: la clave del botón que abrió la ficha.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const open = Boolean(current || draft);

  // Ficha abierta: el foco entra en ella; Esc la cierra y devuelve el foco a donde estaba.
  useEffect(() => {
    if (!open) return;
    // La acción principal de la ficha; si no hay, el primer campo.
    const sheet = sideRef.current?.querySelector(".p-sheet-wrap");
    const first = sheet?.querySelector<HTMLElement>(".p-cta:not(:disabled)") ?? sheet?.querySelector<HTMLElement>("input, select, textarea, button:not([aria-label=Cerrar])");
    first?.focus({ preventScroll: true });
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setSelected(null);
      setDraft(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, selected, draft?.startsAt, draft?.courtId]);
  useEffect(() => {
    if (open || !returnTo) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-k="${returnTo}"]`)?.focus({ preventScroll: true });
  }, [open, returnTo, gridRef]);

  // Espacios libres como botones, para recepción con teclado: uno por cada tramo sin reserva y por venir.
  const step = reception.granularity / 60;
  const slotStarts = Array.from({ length: Math.round((closes - opens) / step) }, (_, i) => opens + i * step);
  const slotIso = (h: number) =>
    `${reception.date}T${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}:00${reception.utcOffset}`;
  const busy = (courtId: string, h: number) => {
    const a = Date.parse(slotIso(h)), z = a + reception.granularity * 60_000;
    return visible.some((b) => b.court_id === courtId && Date.parse(b.starts_at) < z && Date.parse(b.ends_at) > a);
  };

  // P66 · Tocar un espacio libre abre la captura con esa cancha y esa hora.
  function pickSlot(e: React.MouseEvent<HTMLDivElement>, court: { id: string; label: string }) {
    if (e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    openDraft(court, opens + Math.floor(y / PX / step) * step);
  }
  function openDraft(court: { id: string; label: string }, h: number) {
    const startsAt = slotIso(h);
    if (now > 0 && Date.parse(startsAt) <= now) return;
    setReturnTo(`${court.id}-${h}`);
    setSelected(null);
    setDraft({ courtId: court.id, courtLabel: court.label, startsAt });
  }

  return (
    <div className="p-agenda">
      <div className="min-w-0">
      <div className="agw" ref={gridRef} role="group" aria-label="Agenda del día: flechas para moverte, Enter para abrir" style={{ gridTemplateColumns: `40px repeat(${courts.length}, minmax(0, 1fr))` }}>
        {isToday && now > 0 && (() => {
          const h = hourOf(new Date(now).toISOString());
          if (h < opens || h > closes) return null;
          return <div className="ag-now" style={{ top: 40 + 3 + (h - opens) * PX }} aria-hidden="true"><span>{timeIn(new Date(now).toISOString(), timeZone)}</span></div>;
        })()}
        <div className="agh">
          {hours.map((h) => (
            <span key={h} style={{ top: (h - opens) * PX }}>{String(h).padStart(2, "0")}:00</span>
          ))}
        </div>
        {courts.map((c) => (
          <div key={c.id} className={c.is_active ? "" : "mt"}>
            <div className="agt">{c.label}<small>{(() => {
              const h = visible.filter((b) => b.court_id === c.id && !["blocked", "hold"].includes(b.status))
                .reduce((n, b) => n + (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 3_600_000, 0);
              return c.is_active ? (h ? `${h % 1 ? h.toFixed(1) : h} h` : "libre") : "cerrada";
            })()}</small></div>
            <div className={`agb ${c.is_active ? "pick" : ""}`} style={{ height: (closes - opens) * PX }}
              onClick={c.is_active ? (e) => pickSlot(e, c) : undefined}>
              {draft?.courtId === c.id && (() => {
                const s = hourOf(draft.startsAt);
                return <span className="blk ghost" style={{ top: (s - opens) * PX, height: PX - 3 }} aria-hidden="true"><b>Nueva</b><small>{timeIn(draft.startsAt, timeZone)}</small></span>;
              })()}
              {!c.is_active && <span className="mtx">Mantenimiento</span>}
              {c.is_active && now > 0 && slotStarts.map((h) =>
                Date.parse(slotIso(h)) <= now || busy(c.id, h) ? null : (
                  <button key={h} type="button" className="ag-slot" tabIndex={-1} data-k={`${c.id}-${h}`}
                    style={{ top: (h - opens) * PX, height: step * PX - 1 }}
                    aria-label={`Cancha ${c.label}, ${timeIn(slotIso(h), timeZone)} libre: apartar`}
                    onClick={() => openDraft(c, h)} />
                ))}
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
                      tabIndex={-1}
                      data-k={b.id}
                      onClick={() => { setReturnTo(b.id); setDraft(null); setSelected(b.id); }}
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
      <ul className="p-legend" aria-label="Qué significa cada color">
        <li className="c-conf">Confirmada</li>
        <li className="c-ant">Esperando anticipo</li>
        <li className="c-new">Nueva por la web</li>
        <li className="c-hold">Retenida</li>
        <li className="c-blk">Cancha cerrada</li>
      </ul>
      <p className="p-muted mt-2 text-[13px]">Toca un espacio libre para apartar por teléfono o mostrador, una reserva para cobrar o cancelar, y una cancha cerrada para reabrirla.</p>
      <p className="p-keys" aria-hidden="true"><span><kbd>Tab</kbd> entra a la agenda</span><span><kbd>←</kbd> <kbd>↑</kbd> <kbd>↓</kbd> <kbd>→</kbd> te mueves</span><span><kbd>Enter</kbd> abre</span><span><kbd>Esc</kbd> cierra</span></p>

      {(current || draft) && <div className="h-80 lg:hidden" aria-hidden="true" />}
      </div>

      {/* Celular y iPad: avisos arriba y ficha flotante abajo. PC: columna derecha. */}
      <div className="p-agenda-side" ref={sideRef}>
      {draft && !current && (
        <div className="p-sheet-wrap">
          <div className="mx-auto max-w-3xl">
            <NewBookingSheet key={draft.courtId + draft.startsAt} draft={draft} venueId={reception.venueId} durations={reception.durations}
              timeZone={timeZone} clubName={reception.clubName} onClose={() => setDraft(null)} />
          </div>
        </div>
      )}
      {current && (
        <div className="p-sheet-wrap">
          <div className="mx-auto max-w-3xl">
            {current.status === "hold" ? (
              <HoldSheet key={current.id} hold={current} timeZone={timeZone}
                courtLabel={courts.find((c) => c.id === current.court_id)?.label ?? ""}
                secondsLeft={current.hold_expires_at && now > 0 ? Math.max(0, Math.floor((Date.parse(current.hold_expires_at) - now) / 1000)) : 0}
                onClose={() => setSelected(null)}
                onRetake={() => {
                  const c = courts.find((x) => x.id === current.court_id);
                  setSelected(null);
                  if (c) setDraft({ courtId: c.id, courtLabel: c.label, startsAt: current.starts_at });
                }} />
            ) : current.status === "blocked" ? (
              <BlockSheet key={current.id} block={current} timeZone={timeZone} onClose={() => setSelected(null)} />
            ) : (
            <BookingSheet
              key={current.id}
              booking={current}
              timeZone={timeZone}
              now={now}
              currentUserId={currentUserId}
              undoSeconds={undoSeconds}
              move={{ courts: courts.filter((c) => c.is_active), granularity: reception.granularity, opens, closes }}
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
