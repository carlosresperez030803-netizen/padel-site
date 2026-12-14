"use client";

import { useState, useTransition } from "react";
import { money } from "@/lib/format";
import { closeCashDay } from "./actions";

type Method = "transfer" | "cash" | "card";
export type CashLine = {
  method: Method;
  deposit_cents: number;
  balance_cents: number;
  expected_cents: number;
  closed_expected_cents: number | null;
  declared_cents: number | null;
  note: string | null;
};

const LABEL: Record<Method, string> = { cash: "Efectivo", card: "Terminal", transfer: "Transferencia" };
const DECLARED_LABEL: Record<Method, string> = { cash: "Contado", card: "Cierre de terminal", transfer: "Visto en el banco" };
const ORDER: Method[] = ["cash", "card", "transfer"];

const toCents = (v: string) => (v.trim() === "" ? null : Math.round(Number(v.replace(",", ".")) * 100));
const diffText = (d: number) => (d === 0 ? "$0" : `${d > 0 ? "+" : "−"}${money(Math.abs(d))}`);

export function CashClose({ clubId, date, lines, closed }: {
  clubId: string;
  date: string;
  lines: CashLine[];
  closed: { at: string; note: string | null } | null;
}) {
  const byMethod = Object.fromEntries(lines.map((l) => [l.method, l])) as Record<Method, CashLine>;
  const [declared, setDeclared] = useState<Record<Method, string>>({ cash: "", card: "", transfer: "" });
  const [notes, setNotes] = useState<Record<Method, string>>({ cash: "", card: "", transfer: "" });
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const total = (f: (l: CashLine) => number) => ORDER.reduce((s, m) => s + f(byMethod[m]), 0);

  if (closed) {
    const after = ORDER.some((m) => byMethod[m].expected_cents !== byMethod[m].closed_expected_cents);
    return (
      <section className="p-sheet mt-4">
        <div className="flex items-center justify-between">
          <p className="font-bold">Corte cerrado</p>
          <span className="p-tag l">{closed.at}</span>
        </div>
        <table className="mt-2 w-full text-sm">
          <thead className="p-muted text-left"><tr><th className="py-1 font-normal">Forma</th><th className="text-right font-normal">Esperado</th><th className="text-right font-normal">Declarado</th><th className="text-right font-normal">Diferencia</th></tr></thead>
          <tbody>
            {ORDER.map((m) => {
              const l = byMethod[m];
              const exp = l.closed_expected_cents ?? 0;
              return (
                <tr key={m} className="border-t border-[#222a2f] align-top">
                  <td className="py-2">{LABEL[m]}{l.note && <div className="p-muted text-xs">{l.note}</div>}</td>
                  <td className="py-2 text-right">{money(exp)}</td>
                  <td className="py-2 text-right">{l.declared_cents == null ? <span className="text-[#e0b84a]">Pendiente de verificar</span> : money(l.declared_cents)}</td>
                  <td className={`py-2 text-right ${l.declared_cents != null && l.declared_cents !== exp ? "text-[#ff8a7a]" : ""}`}>
                    {l.declared_cents == null ? "—" : diffText(l.declared_cents - exp)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {closed.note && <p className="p-muted mt-2 text-sm">Nota: {closed.note}</p>}
        {after && (
          <p className="mt-3 text-sm text-[#e0b84a]">
            Movimientos después del corte:{" "}
            {ORDER.filter((m) => byMethod[m].expected_cents !== byMethod[m].closed_expected_cents)
              .map((m) => `${LABEL[m]} ${diffText(byMethod[m].expected_cents - (byMethod[m].closed_expected_cents ?? 0))}`)
              .join(" · ")}
          </p>
        )}
      </section>
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cash = toCents(declared.cash);
    const card = toCents(declared.card);
    if (cash == null || card == null || Number.isNaN(cash) || Number.isNaN(card)) {
      setError("Escribe lo contado en efectivo y en terminal (puede ser 0).");
      return;
    }
    const transfer = toCents(declared.transfer);
    start(async () => {
      const r = await closeCashDay({
        clubId,
        date,
        declared: { cash, card, transfer: transfer != null && !Number.isNaN(transfer) ? transfer : null },
        notes,
        note: note || undefined,
      });
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <form onSubmit={submit} className="p-sheet mt-4">
      <p className="font-bold">Cerrar el corte del día</p>
      <p className="p-muted mb-2 text-sm">Cuenta el efectivo y revisa la terminal. Si no puedes ver el banco, deja la transferencia vacía y quedará «Pendiente de verificar».</p>
      {ORDER.map((m) => {
        const l = byMethod[m];
        const d = toCents(declared[m]);
        const diff = d == null || Number.isNaN(d) ? null : d - l.expected_cents;
        return (
          <div key={m} className="border-t border-[#222a2f] py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <b>{LABEL[m]}</b>
                <div className="p-muted text-xs">Esperado {money(l.expected_cents)}</div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <span className="p-muted">{DECLARED_LABEL[m]}</span>
                <input inputMode="decimal" value={declared[m]} placeholder={m === "transfer" ? "—" : "0"}
                  onChange={(e) => setDeclared({ ...declared, [m]: e.target.value })} className="p-in w-24 text-right" />
              </label>
            </div>
            {diff != null && (
              <p className={`mt-1 text-right text-sm ${diff !== 0 ? "text-[#ff8a7a]" : "text-[#d4f53c]"}`}>Diferencia {diffText(diff)}</p>
            )}
            {diff != null && diff !== 0 && (
              <input required minLength={3} maxLength={300} value={notes[m]} placeholder="¿Por qué hay diferencia?"
                onChange={(e) => setNotes({ ...notes, [m]: e.target.value })} className="p-in mt-2 w-full text-sm" />
            )}
          </div>
        );
      })}
      <div className="flex justify-between border-t border-[#222a2f] py-3 font-bold">
        <span>Total esperado</span><span>{money(total((l) => l.expected_cents))}</span>
      </div>
      <input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota del corte (opcional)" className="p-in w-full text-sm" />
      {error && <p role="alert" className="mt-2 rounded-lg bg-[#4a2b1d] p-2 text-sm text-[#ffc6a8]">{error}</p>}
      <button type="submit" disabled={pending} className="p-cta mt-3 w-full">{pending ? "Cerrando…" : "Cerrar corte"}</button>
    </form>
  );
}
