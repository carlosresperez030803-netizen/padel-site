"use client";

import { useRef, useState, useTransition } from "react";
import { money, timeIn } from "@/lib/format";
import { METHOD_LABEL as METHOD } from "@/lib/labels";
import { MoveBooking, type MoveOptions } from "./move-booking";
import { cancelBooking, markContacted, markPayment, restoreBooking, reversePayment } from "./actions";

const REASONS = ["Mantenimiento de la cancha", "Lluvia o clima", "Lo pidió el jugador", "Evento del club"];

export type Payment = {
  id: string;
  kind: "payment" | "undo" | "correction";
  method: "transfer" | "cash" | "card";
  amount_cents: number;
  reverses_payment_id: string | null;
  reason: string | null;
  created_at: string;
  created_by: string;
};

type Booking = {
  id: string;
  court_id?: string;
  folio: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
  player_name: string | null;
  player_phone: string | null;
  price_cents: number;
  extras_cents?: number;
  deposit_cents: number | null;
  deposit_due_at: string | null;
  channel: "web" | "reception";
  status_reason: string | null;
  payments: Payment[];
};

const STATUS: Record<string, [string, string]> = {
  reserved: ["Esperando anticipo", "a"],
  confirmed: ["Confirmada", "l"],
  in_review: ["En revisión", "r"],
  displaced: ["Desplazada", ""],
  expired: ["Vencida", ""],
  cancelled: ["Cancelada", ""],
  completed: ["Finalizada", ""],
  no_show: ["Inasistencia", ""],
};

export function BookingSheet({ booking: b, timeZone, now, currentUserId, undoSeconds, onClose, move }: {
  booking: Booking;
  move?: MoveOptions;
  timeZone: string;
  now: number;
  currentUserId: string;
  undoSeconds: number;
  onClose: () => void;
}) {
  const paid = b.payments.reduce((s, p) => s + p.amount_cents, 0);
  const reversed = new Set(b.payments.map((p) => p.reverses_payment_id).filter(Boolean));
  const depositMissing = Math.max(0, (b.deposit_cents ?? 0) - paid);
  const balance = b.price_cents - paid;
  const suggested = depositMissing > 0 ? depositMissing : balance;

  // Vacío = usar el importe sugerido (anticipo faltante o saldo).
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Payment["method"]>("transfer");
  // Una clave por intención de cobro: el doble toque no duplica el ingreso (P59).
  const key = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const payable = ["reserved", "confirmed", "in_review", "expired", "completed", "no_show"].includes(b.status) && balance > 0;
  const amountCents = amount.trim() === "" ? suggested : Math.round(Number(amount.replace(",", ".")) * 100);
  const [label, tone] = STATUS[b.status] ?? [b.status, ""];

  function mark() {
    setError(null);
    start(async () => {
      key.current ??= crypto.randomUUID();
      const r = await markPayment({ bookingId: b.id, amountCents, method, key: key.current });
      if (r.ok) {
        key.current = null;
        setAmount("");
      } else setError(r.error);
    });
  }

  // P77: cancelar con motivo, en el mismo panel. Después, avisar al jugador con un borrador (D-14).
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");
  const [after, setAfter] = useState<{ notice: string | null; name?: string } | null>(null);
  const [told, setTold] = useState(false);
  function cancel() {
    const reason = why.trim();
    if (reason.length < 3) { setError("Escribe o elige el motivo de la cancelación."); return; }
    setError(null);
    start(async () => {
      const r = await cancelBooking({ bookingId: b.id, reason });
      if (r.ok) { setAsking(false); setAfter({ notice: r.notice ?? null, name: r.name }); } else setError(r.error);
    });
  }
  function contacted() {
    start(async () => {
      const r = await markContacted({ bookingId: b.id });
      if (r.ok) setTold(true); else setError(r.error);
    });
  }
  function restore() {
    setError(null);
    start(async () => {
      const r = await restoreBooking({ bookingId: b.id });
      if (!r.ok) setError(r.error);
    });
  }

  function reverse(p: Payment, canUndo: boolean) {
    let reason: string | undefined;
    if (!canUndo) {
      reason = window.prompt("Motivo de la corrección (queda en el historial):")?.trim();
      if (!reason) return;
    }
    setError(null);
    start(async () => {
      const r = await reversePayment({ paymentId: p.id, reason });
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <section className="p-sheet shadow-[0_-20px_40px_-20px_rgba(0,0,0,.8)]" aria-label="Reserva seleccionada">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold">{b.player_name}</p>
          <p className="p-muted text-sm">
            {timeIn(b.starts_at, timeZone)}–{timeIn(b.ends_at, timeZone)} · Folio <span className="font-mono">{b.folio}</span> · {b.channel === "web" ? "web" : "recepción"}
          </p>
          {b.player_phone && <a href={`tel:${b.player_phone}`} className="text-sm text-[#d4f53c] underline">{b.player_phone}</a>}
        </div>
        <div className="flex items-center gap-2">
          <span className={`p-tag whitespace-nowrap ${after ? "" : tone}`}>{after ? "Cancelada" : label}</span>
          <button type="button" onClick={onClose} className="mp" aria-label="Cerrar">✕</button>
        </div>
      </div>

      <ul className="p-rows mt-2">
        {(b.extras_cents ?? 0) > 0 && <li><span>Incluye equipo</span><b>{money(b.extras_cents ?? 0)}</b></li>}
        <li><span>Total</span><b>{money(b.price_cents)}</b></li>
        <li><span>Pagado</span><b>{money(paid)}</b></li>
        <li><span>Saldo</span><b>{money(balance)}</b></li>
        {b.status === "reserved" && depositMissing > 0 && b.deposit_due_at && (
          <li><span>Anticipo pendiente</span><b>{money(depositMissing)} antes de {timeIn(b.deposit_due_at, timeZone)}</b></li>
        )}
      </ul>

      {b.payments.length > 0 && (
        <ul className="mt-2 grid gap-1 border-t border-[#222a2f] pt-2 text-sm">
          {b.payments.map((p) => {
            const isPayment = p.kind === "payment";
            const canUndo = now > 0 && p.created_by === currentUserId && now - new Date(p.created_at).getTime() < undoSeconds * 1000;
            return (
              <li key={p.id} className={`flex items-center justify-between gap-2 ${isPayment && reversed.has(p.id) ? "line-through opacity-50" : ""}`}>
                <span>
                  {isPayment ? "Pago" : p.kind === "undo" ? "Deshecho" : `Corrección: ${p.reason}`} · {METHOD[p.method]} · {money(Math.abs(p.amount_cents))}
                </span>
                {isPayment && !reversed.has(p.id) && (
                  <button type="button" disabled={pending} onClick={() => reverse(p, canUndo)} className="mp disabled:opacity-40">
                    {canUndo ? "Deshacer" : "Corregir"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {payable && !after && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`amt-${b.id}`}>Importe</label>
          <input id={`amt-${b.id}`} inputMode="decimal" value={amount} placeholder={String(suggested / 100)}
            onChange={(e) => setAmount(e.target.value)} className="p-in w-24" />
          <label className="sr-only" htmlFor={`met-${b.id}`}>Forma de pago</label>
          <select id={`met-${b.id}`} value={method} onChange={(e) => setMethod(e.target.value as Payment["method"])} className="p-in">
            {Object.entries(METHOD).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button type="button" disabled={pending || !(amountCents > 0)} onClick={mark} className="p-cta flex-1">
            {pending ? "Registrando…" : `Marcar ${amountCents > 0 ? money(amountCents) : ""} · ${METHOD[method]}`}
          </button>
        </div>
      )}
      {b.status === "displaced" && (
        <div className="mt-3 rounded-lg border border-[#5a2b25] p-2 text-sm">
          <p className="text-[#ff8a7a]">Desplazada por cierre{b.status_reason ? `: ${b.status_reason}` : ""}. Avísale desde «Avisos» y decide: confirmarla al reabrir o cancelarla.</p>
          <button type="button" disabled={pending} onClick={restore} className="mp mt-2">Confirmar de nuevo (cancha reabierta)</button>
        </div>
      )}
      {after && (
        <div className="p-notify mt-3" role="status">
          <p className="font-bold">Reserva cancelada. Avísale a {after.name?.split(" ")[0] ?? "la persona"}.</p>
          {after.notice ? (
            <>
              <p className="p-muted mt-1 text-sm">Se abre WhatsApp con el mensaje listo: motivo, folio y qué pasa con lo que pagó. Revísalo y envíalo.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={after.notice} target="_blank" rel="noopener noreferrer" className="p-cta grid place-items-center px-4" onClick={() => setTold(false)}>Avisar por WhatsApp</a>
                {told ? <span className="p-tag l self-center">Contacto realizado</span>
                  : <button type="button" className="mp" disabled={pending} onClick={contacted}>Ya le avisé</button>}
                <button type="button" className="mp" onClick={onClose}>Cerrar</button>
              </div>
            </>
          ) : (
            <div className="mt-2 flex gap-2"><p className="p-muted text-sm">No tiene WhatsApp registrado: llámale o avísale en el club.</p><button type="button" className="mp" onClick={onClose}>Cerrar</button></div>
          )}
          <p className="p-muted mt-2 text-xs">Si lo dejas para después, queda en «Avisos» hasta que marques el contacto.</p>
        </div>
      )}
      {!after && move && b.court_id && ["reserved", "confirmed", "in_review", "displaced"].includes(b.status) && !asking && (
        <MoveBooking key={b.starts_at + b.court_id} bookingId={b.id} courtId={b.court_id} startsAt={b.starts_at} timeZone={timeZone} options={move} onMoved={onClose} />
      )}
      {!after && ["reserved", "confirmed", "in_review", "displaced"].includes(b.status) && !asking && (
        <button type="button" disabled={pending} onClick={() => setAsking(true)} className="mt-3 text-sm text-[#ff8a7a] underline">Cancelar reserva</button>
      )}
      {!after && asking && (
        <div className="p-notify danger mt-3">
          <p className="font-bold">¿Por qué se cancela?</p>
          <p className="p-muted text-xs">Queda en el historial y va en el mensaje para el jugador.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {REASONS.map((x) => (
              <button key={x} type="button" className={`mp ${why === x ? "on" : ""}`} aria-pressed={why === x} onClick={() => setWhy(x)}>{x}</button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`why-${b.id}`}>Motivo</label>
          <input id={`why-${b.id}`} className="p-in mt-2 w-full" maxLength={300} placeholder="U otro motivo" value={why} onChange={(e) => setWhy(e.target.value)} />
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={pending} onClick={cancel} className="p-cta p-danger flex-1">{pending ? "Cancelando…" : "Cancelar reserva"}</button>
            <button type="button" disabled={pending} onClick={() => { setAsking(false); setError(null); }} className="mp">No cancelar</button>
          </div>
        </div>
      )}
      {b.status === "in_review" && <p className="mt-2 text-sm text-[#ff8a7a]">Se corrigió el anticipo fuera de plazo. Contacta al jugador y decide (P73).</p>}
      {error && <p role="alert" className="mt-2 rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
    </section>
  );
}
