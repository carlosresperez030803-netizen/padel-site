"use client";

import { useState, useTransition } from "react";
import { addPair, generateBracket, recordResult, removePair } from "./bracket-actions";

export function GenerateBracket({ categoryId, again, pairs }: { categoryId: string; again: boolean; pairs: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="p-bk-gen">
      <button type="button" className={again ? "mp" : "p-cta"} disabled={pending || pairs < 2} onClick={() => {
        const ask = again ? "¿Rehacer el cuadro? Se vuelve a sortear el orden de las parejas." : `¿Armar el cuadro con ${pairs} parejas? El orden se sortea y se cierran las inscripciones del torneo.`;
        if (confirm(ask)) start(async () => setMsg((await generateBracket({ categoryId })).message));
      }}>{pending ? "Armando…" : again ? "Volver a sortear" : "Armar cuadro"}</button>
      {msg && <small role="status">{msg}</small>}
    </div>
  );
}

export function MatchEditor({ matchId, e1, e2, n1, n2, winner, score }: {
  matchId: string; e1: string | null; e2: string | null; n1: string | null; n2: string | null; winner: string | null; score: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(winner);
  const [text, setText] = useState(score ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!e1 || !e2) return null;
  const save = (w: string | null, s: string) => start(async () => {
    setErr(null);
    const r = await recordResult({ matchId, winner: w, score: s });
    if (r.ok) setOpen(false); else setErr(r.message);
  });
  if (!open) return <button type="button" className="p-bk-edit" onClick={() => setOpen(true)}>{winner ? "Corregir" : "Capturar resultado"}</button>;
  return (
    <div className="p-bk-form">
      <div className="p-seg" role="group" aria-label="Ganador">
        <button type="button" aria-pressed={pick === e1} onClick={() => setPick(e1)}>{n1}</button>
        <button type="button" aria-pressed={pick === e2} onClick={() => setPick(e2)}>{n2}</button>
      </div>
      <input className="p-in" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} placeholder="Marcador, p. ej. 6-4 3-6 10-8" aria-label="Marcador" />
      <div className="p-fx-actions">
        <button type="button" className="p-cta" disabled={pending || !pick} onClick={() => save(pick, text)}>{pending ? "Guardando…" : "Guardar"}</button>
        {winner && <button type="button" className="mp" disabled={pending} onClick={() => { if (confirm("¿Borrar este resultado?")) save(null, ""); }}>Borrar resultado</button>}
        <button type="button" className="mp" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      {err && <small className="p-fx-warn">{err}</small>}
    </div>
  );
}

/** Alta de pareja desde el panel: un formulario corto que se abre en la categoría. */
export function AddPair({ categoryId, full, locked }: { categoryId: string; full: boolean; locked: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (locked) return null;
  if (!open) {
    return (
      <div className="p-pair-add">
        <button type="button" className="mp" disabled={full} onClick={() => { setMsg(null); setOpen(true); }}>
          {full ? "Categoría llena" : "+ Agregar pareja"}
        </button>
        {msg?.ok && <small role="status" className="p-muted">{msg.text}</small>}
      </div>
    );
  }
  return (
    <form className="p-pair-form" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const r = await addPair({ categoryId, player1: String(f.get("p1") ?? ""), player2: String(f.get("p2") ?? ""), phone: String(f.get("phone") ?? "") });
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) setOpen(false);
        });
      }}>
      <input name="p1" className="p-in" required minLength={2} maxLength={80} placeholder="Jugador 1" aria-label="Jugador 1" autoFocus />
      <input name="p2" className="p-in" required minLength={2} maxLength={80} placeholder="Jugador 2" aria-label="Jugador 2" />
      <input name="phone" className="p-in" required inputMode="tel" placeholder="WhatsApp de contacto" aria-label="WhatsApp de contacto" />
      <div className="p-fx-actions">
        <button type="submit" className="p-cta" disabled={pending}>{pending ? "Inscribiendo…" : "Inscribir"}</button>
        <button type="button" className="mp" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      {msg && !msg.ok && <small role="alert" className="p-fx-warn">{msg.text}</small>}
    </form>
  );
}

export function RemovePair({ entryId, name, hasBracket }: { entryId: string; name: string; hasBracket: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="p-pair-x" disabled={pending} aria-label={`Dar de baja a ${name}`} title="Dar de baja"
        onClick={() => {
          const ask = `¿Dar de baja a ${name}?${hasBracket ? " El cuadro de esta categoría se borra para volver a armarlo." : ""}`;
          if (confirm(ask)) start(async () => { const r = await removePair({ entryId }); if (!r.ok) setErr(r.message); });
        }}>{pending ? "…" : "Dar de baja"}</button>
      {err && <small role="alert" className="p-fx-warn">{err}</small>}
    </>
  );
}
