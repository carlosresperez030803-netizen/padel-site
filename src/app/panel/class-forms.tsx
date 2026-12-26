"use client";

import { useState, useTransition } from "react";
import { addStudent, createClass, deleteClass, deleteTournament, updateClass } from "./class-actions";

const WEEKDAY = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const SIZES = [4, 6, 8];

export type Contact = { name: string; href: string | null };

/** Lista de personas con su botón de WhatsApp: el mensaje va listo y lo envía quien atiende (D-14). */
export function NotifyList({ people, label }: { people: Contact[]; label: string }) {
  if (!people.length) return null;
  return (
    <ul className="p-notify-list">
      {people.map((c, i) => (
        <li key={i}>
          <span>{c.name}</span>
          {c.href ? <a className="mp grid place-items-center" href={c.href} target="_blank" rel="noopener noreferrer">{label}</a>
            : <small className="p-muted">Sin WhatsApp</small>}
        </li>
      ))}
    </ul>
  );
}

/** Cupo de un toque. El profesor decide: 4, 6, 8 u otro número. */
export function CapacityPicker({ id, capacity, taken }: { id: string; capacity: number; taken: number }) {
  const [pending, start] = useTransition();
  const [other, setOther] = useState(!SIZES.includes(capacity));
  const [value, setValue] = useState(String(capacity));
  const [msg, setMsg] = useState<string | null>(null);
  const save = (n: number) => start(async () => {
    if (n < taken) { setMsg(`Ya hay ${taken} inscritos en la próxima fecha: el cupo nuevo aplica a quien se inscriba después.`); }
    else setMsg(null);
    const r = await updateClass({ id, capacity: n });
    if (!r.ok) setMsg(r.message);
  });
  return (
    <div className="p-cap" role="group" aria-label="Cupo por clase">
      <span className="p-muted text-xs">Cupo</span>
      {SIZES.map((n) => (
        <button key={n} type="button" className="mp" aria-pressed={!other && capacity === n} disabled={pending}
          onClick={() => { setOther(false); save(n); }}>{n}</button>
      ))}
      {other ? (
        <span className="flex items-center gap-1">
          <input className="p-in w-16" type="number" min={1} max={16} value={value} aria-label="Otro cupo"
            onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(Number(value)); }} />
          <button type="button" className="mp" disabled={pending} onClick={() => save(Number(value))}>Guardar</button>
        </span>
      ) : (
        <button type="button" className="mp" aria-pressed={!SIZES.includes(capacity)} onClick={() => setOther(true)}>
          {SIZES.includes(capacity) ? "Otro" : capacity}
        </button>
      )}
      {msg && <small className="p-muted basis-full">{msg}</small>}
    </div>
  );
}

/** Pausar, reanudar o eliminar. Antes de eliminar, muestra a quién avisar. */
export function ClassActions({ id, title, active, upcoming }: { id: string; title: string; active: boolean; upcoming: Contact[] }) {
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [gone, setGone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      {gone && <span data-gone hidden />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="mp" disabled={pending}
          onClick={() => start(async () => { const r = await updateClass({ id, active: !active }); if (!r.ok) setErr(r.message); })}>
          {active ? "Pausar clase" : "Reanudar clase"}
        </button>
        {!asking && <button type="button" className="mp p-mp-danger" onClick={() => setAsking(true)}>Eliminar clase</button>}
      </div>
      {asking && (
        <div className="p-notify danger">
          <p className="font-bold">¿Eliminar «{title}»?</p>
          {upcoming.length ? (
            <>
              <p className="p-muted text-sm">Hay {upcoming.length} {upcoming.length === 1 ? "persona inscrita" : "personas inscritas"} en las próximas fechas. Avísales antes de eliminarla:</p>
              <NotifyList people={upcoming} label="Avisar" />
            </>
          ) : <p className="p-muted text-sm">No tiene inscritos próximos. Se borra junto con su historial de inscripciones.</p>}
          <div className="mt-2 flex gap-2">
            <button type="button" className="p-cta p-danger flex-1" disabled={pending}
              onClick={() => { setGone(true); start(async () => { const r = await deleteClass({ id }); if (!r.ok) { setGone(false); setErr(r.message); } }); }}>
              {pending ? "Eliminando…" : "Eliminar clase"}
            </button>
            <button type="button" className="mp" onClick={() => setAsking(false)}>No eliminar</button>
          </div>
        </div>
      )}
      {err && <small role="alert" className="p-fx-warn">{err}</small>}
    </div>
  );
}

/** Anotar a alguien en una fecha: nombre y WhatsApp, para recordatorios y avisos. */
export function AddStudent({ classId, date, full }: { classId: string; date: string; full: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <div className="p-pair-add">
        <button type="button" className="mp" disabled={full} onClick={() => { setMsg(null); setOpen(true); }}>{full ? "Clase llena" : "+ Agregar alumno"}</button>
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
          const r = await addStudent({ classId, date, name: String(f.get("name") ?? ""), phone: String(f.get("phone") ?? "") });
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) setOpen(false);
        });
      }}>
      <input name="name" className="p-in" required minLength={2} maxLength={80} placeholder="Nombre" aria-label="Nombre" autoFocus />
      <input name="phone" className="p-in" required inputMode="tel" placeholder="WhatsApp (10 dígitos)" aria-label="WhatsApp" />
      <div className="p-fx-actions">
        <button type="submit" className="p-cta" disabled={pending}>{pending ? "Inscribiendo…" : "Inscribir"}</button>
        <button type="button" className="mp" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      {msg && !msg.ok && <small role="alert" className="p-fx-warn">{msg.text}</small>}
    </form>
  );
}

/** Alta de clase en la misma pestaña de Clases. */
export function NewClass({ courts }: { courts: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [cap, setCap] = useState(6);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="p-cta px-5" onClick={() => { setMsg(null); setOpen(true); }}>+ Nueva clase</button>
        {msg?.ok && <small role="status" className="p-muted">{msg.text}</small>}
      </div>
    );
  }
  return (
    <form className="p-act p-newclass" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const r = await createClass({
            title: String(f.get("title") ?? ""), coach: String(f.get("coach") ?? ""), level: String(f.get("level") ?? ""),
            weekday: Number(f.get("weekday")), at: String(f.get("at") ?? ""), minutes: Number(f.get("minutes")),
            capacity: cap, price: Math.round(Number(String(f.get("price") ?? "0").replace(",", ".")) * 100), court: String(f.get("court") ?? ""),
          });
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) setOpen(false);
        });
      }}>
      <b>Nueva clase</b>
      <div className="p-newclass-grid">
        <label>Nombre<input name="title" className="p-in" required minLength={2} maxLength={60} placeholder="Clase de iniciación" autoFocus /></label>
        <label>Profesor<input name="coach" className="p-in" required minLength={2} maxLength={60} placeholder="Nombre de quien la da" /></label>
        <label>Nivel<input name="level" className="p-in" maxLength={40} placeholder="Opcional" /></label>
        <label>Día<select name="weekday" className="p-in" defaultValue={1}>{WEEKDAY.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
        <label>Hora<input name="at" type="time" className="p-in" required defaultValue="19:00" /></label>
        <label>Duración<select name="minutes" className="p-in" defaultValue={60}>{[45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
        <label>Precio por persona (MXN)<input name="price" inputMode="decimal" className="p-in" required defaultValue="250" /></label>
        <label>Cancha<select name="court" className="p-in" defaultValue=""><option value="">Sin cancha fija</option>{courts.map((c) => <option key={c.id} value={c.id}>Cancha {c.label}</option>)}</select></label>
      </div>
      <div className="p-cap" role="group" aria-label="Cupo">
        <span className="p-muted text-xs">Cupo</span>
        {[...SIZES, 10, 12].map((n) => <button key={n} type="button" className="mp" aria-pressed={cap === n} onClick={() => setCap(n)}>{n}</button>)}
      </div>
      <div className="p-fx-actions">
        <button type="submit" className="p-cta" disabled={pending}>{pending ? "Creando…" : "Crear clase"}</button>
        <button type="button" className="mp" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
      {msg && !msg.ok && <small role="alert" className="p-fx-warn">{msg.text}</small>}
    </form>
  );
}

/** Eliminar torneo: primero muestra a qué parejas avisar. */
export function DeleteTournament({ id, name, pairs }: { id: string; name: string; pairs: Contact[] }) {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  if (!asking) return <button type="button" className="mp p-mp-danger" onClick={() => setAsking(true)}>Eliminar torneo</button>;
  return (
    <div className="p-notify danger basis-full">
      <p className="font-bold">¿Eliminar «{name}»?</p>
      {pairs.length ? (
        <>
          <p className="p-muted text-sm">Se borran sus categorías, {pairs.length} {pairs.length === 1 ? "pareja" : "parejas"} y el cuadro. Avísales antes:</p>
          <NotifyList people={pairs} label="Avisar" />
        </>
      ) : <p className="p-muted text-sm">No tiene parejas inscritas.</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" className="p-cta p-danger flex-1" disabled={pending}
          onClick={() => start(async () => { const r = await deleteTournament({ id }); if (!r.ok) setErr(r.message); })}>
          {pending ? "Eliminando…" : "Eliminar torneo"}
        </button>
        <button type="button" className="mp" onClick={() => setAsking(false)}>No eliminar</button>
      </div>
      {err && <small role="alert" className="p-fx-warn">{err}</small>}
    </div>
  );
}
