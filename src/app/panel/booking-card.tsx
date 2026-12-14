"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { money } from "@/lib/format";
import { markPayment, reversePayment } from "./actions";

type Payment = {
  id: string;
  kind: "payment" | "undo" | "correction";
  method: "transfer" | "cash" | "card";
  amount_cents: number;
  reverses_payment_id: string | null;
  reason: string | null;
  created_at: string;
  created_by: string;
};

export type PanelBooking = {
  id: string;
  folio: string | null;
  status: string;
  statusLabel: string;
  payment_status: string;
  time: string;
  player_name: string | null;
  player_phone: string | null;
  price_cents: number;
  deposit_cents: number | null;
  deadline: string | null;
  channel: "web" | "reception";
  holdExpiresAt: string | null;
  payments: Payment[];
};

const METHOD: Record<Payment["method"], string> = { transfer: "Transferencia", cash: "Efectivo", card: "Terminal" };
const TONE: Record<string, string> = {
  hold: "bg-[#eef2ef] text-[#41514a]",
  reserved: "bg-[#fff3d6] text-[#7a5200]",
  confirmed: "bg-[#e3f5ec] text-[#0a5a3c]",
  in_review: "bg-[#fde2e1] text-[#8a1f17]",
  expired: "bg-[#eef2ef] text-[#6b7a72]",
};

export function BookingCard({ booking: b, currentUserId, undoSeconds }: { booking: PanelBooking; currentUserId: string; undoSeconds: number }) {
  const paid = b.payments.reduce((s, p) => s + p.amount_cents, 0);
  const reversed = new Set(b.payments.map((p) => p.reverses_payment_id).filter(Boolean));
  const depositMissing = Math.max(0, (b.deposit_cents ?? 0) - paid);
  const balance = b.price_cents - paid;
  const suggested = depositMissing > 0 ? depositMissing : balance;

  // Vacío = usar el importe sugerido (anticipo faltante o saldo).
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Payment["method"]>("transfer");
  // Una clave por intención de cobro: el doble toque no duplica el ingreso.
  const key = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // El reloj se lee solo en el navegador (0 hasta el primer segundo).
  const [now, setNow] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const payable = ["reserved", "confirmed", "in_review", "expired", "completed", "no_show"].includes(b.status) && balance > 0;
  const amountCents = amount.trim() === "" ? suggested : Math.round(Number(amount.replace(",", ".")) * 100);

  function mark() {
    setError(null);
    start(async () => {
      key.current ??= crypto.randomUUID();
      const r = await markPayment({ bookingId: b.id, amountCents, method, key: key.current });
      if (r.ok) {
        key.current = null;
        setAmount("");
      }
      else setError(r.error);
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

  if (b.status === "hold") {
    const left = b.holdExpiresAt ? Math.max(0, Math.floor((new Date(b.holdExpiresAt).getTime() - now) / 1000)) : 0;
    return (
      <article className="rounded-xl border border-dashed border-[#c9d4ce] p-3 text-sm">
        <div className="flex justify-between"><b>{b.time}</b><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${TONE.hold}`}>En retención</span></div>
        <p className="mt-1 text-[#6b7a72]">{b.channel === "web" ? "Un jugador está llenando sus datos" : "Recepción está capturando"} · {now > 0 && <>libera en {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</>}</p>
      </article>
    );
  }

  return (
    <article className="rounded-xl border border-[#e3eae6] p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <b>{b.time}</b> <span className="font-mono text-xs text-[#6b7a72]">{b.folio}</span>
          <p className="font-bold">{b.player_name}</p>
          {b.player_phone && <a href={`tel:${b.player_phone}`} className="text-xs text-[#6b7a72] underline">{b.player_phone}</a>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${TONE[b.status] ?? TONE.expired}`}>{b.statusLabel}</span>
      </div>

      <p className="mt-2 text-xs text-[#41514a]">
        Total {money(b.price_cents)} · Pagado {money(paid)} · Saldo <b>{money(balance)}</b>
        {b.status === "reserved" && depositMissing > 0 && b.deadline && <> · Anticipo {money(depositMissing)} antes de {b.deadline}</>}
      </p>

      {b.payments.length > 0 && (
        <ul className="mt-2 grid gap-1 border-t border-[#eef2ef] pt-2 text-xs">
          {b.payments.map((p) => {
            const isPayment = p.kind === "payment";
            const canUndo = now > 0 && p.created_by === currentUserId && now - new Date(p.created_at).getTime() < undoSeconds * 1000;
            return (
              <li key={p.id} className={`flex items-center justify-between gap-2 ${isPayment && reversed.has(p.id) ? "line-through opacity-60" : ""}`}>
                <span>
                  {isPayment ? "Pago" : p.kind === "undo" ? "Deshecho" : `Corrección: ${p.reason}`} · {METHOD[p.method]} · {money(Math.abs(p.amount_cents))}
                </span>
                {isPayment && !reversed.has(p.id) && (
                  <button type="button" disabled={pending} onClick={() => reverse(p, canUndo)} className="font-bold underline disabled:opacity-40">
                    {canUndo ? "Deshacer" : "Corregir"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {payable && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`amt-${b.id}`}>Importe</label>
          <input id={`amt-${b.id}`} inputMode="decimal" value={amount} placeholder={String(suggested / 100)} onChange={(e) => setAmount(e.target.value)}
            className="w-20 rounded-lg border border-[#cfdad3] p-2" />
          <label className="sr-only" htmlFor={`met-${b.id}`}>Forma de pago</label>
          <select id={`met-${b.id}`} value={method} onChange={(e) => setMethod(e.target.value as Payment["method"])}
            className="rounded-lg border border-[#cfdad3] bg-white p-2">
            {Object.entries(METHOD).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button type="button" disabled={pending || !(amountCents > 0)} onClick={mark}
            className="min-h-10 flex-1 rounded-lg bg-[var(--brand)] px-3 font-extrabold text-white disabled:opacity-40">
            {pending ? "Registrando…" : `Marcar ${amountCents > 0 ? money(amountCents) : ""} · ${METHOD[method]}`}
          </button>
        </div>
      )}
      {b.status === "in_review" && <p className="mt-2 text-xs text-[#8a1f17]">Se corrigió el anticipo fuera de plazo. Contacta al jugador y decide (P73).</p>}
      {error && <p role="alert" className="mt-2 rounded-lg bg-[#fff3d6] p-2 text-xs text-[#7a5200]">{error}</p>}
    </article>
  );
}
