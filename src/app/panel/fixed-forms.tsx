"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { waLink } from "@/lib/whatsapp";
import { createFixedSlot, decideFixedSlot, setFixedSlotStatus, type FixedResult } from "./fixed-actions";

const DAYS: [number, string][] = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]];
const fmtDate = (d: string) => new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

function Conflicts({ dates }: { dates?: string[] }) {
  if (!dates?.length) return null;
  return <small className="p-fx-warn">Sin cancha: {dates.map(fmtDate).join(", ")}. Esas fechas quedan libres para otros.</small>;
}

export function FixedSlotForm({ courts, durations, today }: { courts: { id: string; label: string }[]; durations: number[]; today: string }) {
  const [state, run, pending] = useActionState<FixedResult | null, FormData>(createFixedSlot, null);
  return (
    <form action={run} className="grid gap-3" key={state?.ok ? `ok-${state.message}` : "form"}>
      <div className="p-fx-grid">
        <label className="p-field"><span>Día</span><select name="weekday" className="p-in" defaultValue={2}>{DAYS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <label className="p-field"><span>Hora</span><input name="time" type="time" step={1800} defaultValue="20:00" required className="p-in" /></label>
        <label className="p-field"><span>Duración</span><select name="minutes" className="p-in" defaultValue={durations.includes(90) ? 90 : durations[0]}>{durations.map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
        <label className="p-field"><span>Cancha</span><select name="courtId" className="p-in" required>{courts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label className="p-field"><span>Nombre</span><input name="name" required minLength={2} maxLength={80} className="p-in" placeholder="Quien reserva" /></label>
        <label className="p-field"><span>Celular</span><input name="phone" required inputMode="tel" className="p-in" placeholder="999 123 4567" /></label>
        <label className="p-field"><span>Desde</span><input name="from" type="date" min={today} defaultValue={today} className="p-in" /></label>
        <label className="p-field"><span>Nota</span><input name="note" maxLength={300} className="p-in" placeholder="Opcional" /></label>
      </div>
      <div className="p-cfg-save">
        {state && <span role="status" className={state.ok ? "ok" : "err"}>{state.message}</span>}
        <button className="p-cta" disabled={pending}>{pending ? "Guardando…" : "Guardar turno fijo"}</button>
      </div>
      {state?.ok && <Conflicts dates={state.conflicts} />}
    </form>
  );
}

export function FixedRequest({ id, title, detail, courts, wa }: {
  id: string; title: string; detail: string; courts: { id: string; label: string }[];
  wa: { phone: string; first: string; when: string; club: string };
}) {
  const approveText = (court: string) => waLink(wa.phone, `Hola ${wa.first}, tu turno fijo en ${wa.club} quedó confirmado: cada ${wa.when} en la cancha ${court}. Cualquier cambio, escríbenos por aquí.`);
  const rejectText = waLink(wa.phone, `Hola ${wa.first}, no tenemos libre el turno fijo de cada ${wa.when}. ¿Te acomoda otro horario?`);
  const router = useRouter();
  const [court, setCourt] = useState("");
  const [result, setResult] = useState<FixedResult | null>(null);
  const [pending, start] = useTransition();
  if (result?.ok) {
    return (
      <div className="p-act-s">
        <p><b>{title}</b><span>{result.message}</span></p>
        <Conflicts dates={result.conflicts} />
        <div className="p-fx-actions">
          <a className="p-cta p-fx-wa" target="_blank" rel="noreferrer" href={result.court ? approveText(result.court) : rejectText}>Avisar por WhatsApp</a>
          <button type="button" className="mp" onClick={() => router.refresh()}>Listo</button>
        </div>
      </div>
    );
  }
  return (
    <div className="p-act-s">
      <p><b>{title}</b></p>
      <small className="p-fx-who">{detail}</small>
      <div className="p-fx-actions">
        <select className="p-in" value={court} onChange={(e) => setCourt(e.target.value)} aria-label="Cancha">
          <option value="">La más libre</option>
          {courts.map((c) => <option key={c.id} value={c.id}>Cancha {c.label}</option>)}
        </select>
        <button type="button" className="p-cta" disabled={pending} onClick={() => start(async () => setResult(await decideFixedSlot({ id, approve: true, courtId: court || null })))}>
          {pending ? "…" : "Aprobar"}
        </button>
        <button type="button" className="mp" disabled={pending} onClick={() => {
          if (!confirm("¿Rechazar esta solicitud?")) return;
          start(async () => setResult(await decideFixedSlot({ id, approve: false })));
        }}>Rechazar</button>
      </div>
      {result && !result.ok && <small className="p-fx-warn">{result.message}</small>}
    </div>
  );
}

export function FixedStatusButtons({ id, status, name }: { id: string; status: "active" | "paused"; name: string }) {
  const [pending, start] = useTransition();
  const set = (s: "active" | "paused" | "ended", ask: string) => {
    if (confirm(ask)) start(async () => { await setFixedSlotStatus({ id, status: s }); });
  };
  return (
    <div className="p-fx-actions">
      {status === "active"
        ? <button type="button" className="mp" disabled={pending} onClick={() => set("paused", `¿Pausar el turno de ${name}? Se liberan sus fechas próximas.`)}>Pausar</button>
        : <button type="button" className="mp" disabled={pending} onClick={() => set("active", `¿Reanudar el turno de ${name}?`)}>Reanudar</button>}
      <button type="button" className="mp" disabled={pending} onClick={() => set("ended", `¿Terminar el turno de ${name}? Se liberan sus fechas próximas y deja de repetirse.`)}>Terminar</button>
    </div>
  );
}
