"use client";

import { useActionState, useState } from "react";
import { fillTemplate, TEMPLATE_LABEL, type TemplateKey } from "@/lib/whatsapp";
import { saveClub, saveCourts, saveHours, saveRates, saveRules, saveTemplates, type SaveState } from "./config-actions";

type Props = {
  readOnly: boolean;
  club: { name: string; city: string; color: string; whatsapp: string };
  rules: { durations: number[]; holdWeb: number; holdReception: number; deadline: number; mode: string; fixed: number; percent: number; transfer: string; policy: string };
  venueId: string;
  hours: { weekday: number; from: string; to: string }[];
  rates: { id: string; name: string; weekdays: number[]; from: string; to: string; minutes: number; price: number }[];
  courts: { id: string; label: string; is_active: boolean }[];
  templates: Record<TemplateKey, string>;
};

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const WD = [1, 2, 3, 4, 5, 6, 0];
const SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const SAMPLE = { nombre: "Ana", club: "", fecha: "jueves 17 de diciembre", hora: "19:00", folio: "8FKZ2M", vence: "17:00", anticipo: "$150", motivo: "lluvia" };

function Section({ id, title, hint, action, readOnly, children }: {
  id: string; title: string; hint: string; readOnly: boolean;
  action: (s: SaveState, f: FormData) => Promise<SaveState>; children: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(action, null);
  return (
    <section id={id} className="p-cfg">
      <header><h2>{title}</h2><p>{hint}</p></header>
      <form action={run}>
        <fieldset disabled={readOnly || pending} className="grid gap-3">{children}</fieldset>
        {!readOnly && (
          <div className="p-cfg-save">
            {state && <span role="status" className={state.ok ? "ok" : "err"}>{state.message}</span>}
            <button className="p-cta">{pending ? "Guardando…" : "Guardar"}</button>
          </div>
        )}
      </form>
    </section>
  );
}

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="p-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

export function ConfigForms(p: Props) {
  const [color, setColor] = useState(p.club.color);
  const [name, setName] = useState(p.club.name);
  const [mode, setMode] = useState(p.rules.mode);
  const [tpl, setTpl] = useState(p.templates);
  const open = new Map(p.hours.map((h) => [h.weekday, h]));

  return (
    <div className="p-cfg-wrap">
      <nav className="p-cfg-nav" aria-label="Secciones">
        <a href="#club">Club</a><a href="#reservas">Reservas y anticipo</a><a href="#horario">Horario</a>
        <a href="#tarifas">Tarifas</a><a href="#canchas">Canchas</a><a href="#textos">Textos de WhatsApp</a>
      </nav>
      <div className="grid gap-5">
        {p.readOnly && <p className="p-note">Solo el propietario puede cambiar la configuración. Aquí ves cómo está hoy.</p>}

        <Section id="club" title="Club" hint="Lo que ven los jugadores en su página de reserva y en el folio." action={saveClub} readOnly={p.readOnly}>
          <div className="p-cfg-2">
            <Field label="Nombre"><input name="name" className="p-in" defaultValue={p.club.name} onChange={(e) => setName(e.target.value)} required /></Field>
            <Field label="Ciudad"><input name="city" className="p-in" defaultValue={p.club.city} placeholder="Mérida, Yuc." /></Field>
            <Field label="WhatsApp del club" hint="10 dígitos. Aquí llegan los comprobantes."><input name="whatsapp" className="p-in" inputMode="tel" defaultValue={p.club.whatsapp} required /></Field>
            <Field label="Color de la marca">
              <span className="flex items-center gap-2">
                <input type="color" name="color" value={color} onChange={(e) => setColor(e.target.value)} className="p-color" />
                <code className="text-sm">{color}</code>
              </span>
            </Field>
          </div>
          <div className="p-preview" style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${color} 70%, white), ${color})` }} aria-hidden="true">
            <b>{name || "Tu club"}</b><span>Reserva tu cancha</span>
          </div>
        </Section>

        <Section id="reservas" title="Reservas y anticipo" hint="Cuánto tiempo se guarda una cancha y cuánto se pide para apartarla." action={saveRules} readOnly={p.readOnly}>
          <Field label="Duraciones que se pueden reservar">
            <span className="flex gap-2">
              {[60, 90, 120].map((m) => (
                <label key={m} className="p-chk"><input type="checkbox" name="durations" value={m} defaultChecked={p.rules.durations.includes(m)} />{m} min</label>
              ))}
            </span>
          </Field>
          <div className="p-cfg-3">
            <Field label="Retención en la web" hint="Minutos para llenar datos."><input name="holdWeb" type="number" min={1} max={60} className="p-in" defaultValue={p.rules.holdWeb} /></Field>
            <Field label="Retención en recepción" hint="Minutos para capturar una llamada."><input name="holdReception" type="number" min={1} max={120} className="p-in" defaultValue={p.rules.holdReception} /></Field>
            <Field label="Plazo del anticipo" hint="Horas para pagar; nunca después del partido."><input name="deadline" type="number" min={1} max={168} className="p-in" defaultValue={p.rules.deadline} /></Field>
          </div>
          <Field label="Anticipo">
            <span className="p-seg" role="radiogroup">
              {[["fixed", "Monto fijo"], ["percent", "Porcentaje"], ["none", "Sin anticipo"]].map(([v, l]) => (
                <label key={v} className="p-seg-opt"><input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} />{l}</label>
              ))}
            </span>
          </Field>
          {mode === "fixed" && <Field label="Monto del anticipo (MXN)"><input name="fixed" inputMode="decimal" className="p-in w-40" defaultValue={p.rules.fixed} /></Field>}
          {mode === "percent" && <Field label="Porcentaje del total"><input name="percent" type="number" min={1} max={100} className="p-in w-40" defaultValue={p.rules.percent} /></Field>}
          <Field label="Cómo pagar el anticipo" hint="Aparece en el folio: CLABE, banco, a nombre de quién."><textarea name="transfer" rows={3} className="p-in" defaultValue={p.rules.transfer} /></Field>
          <Field label="Política de cancelación" hint="El jugador la acepta antes de apartar."><textarea name="policy" rows={3} className="p-in" defaultValue={p.rules.policy} /></Field>
        </Section>

        <Section id="horario" title="Horario" hint="Fuera de este horario no se puede reservar." action={saveHours} readOnly={p.readOnly}>
          <input type="hidden" name="venueId" value={p.venueId} />
          <ul className="p-hours">
            {WD.map((wd, i) => {
              const h = open.get(wd);
              return (
                <li key={wd}>
                  <label className="p-chk"><input type="checkbox" name={`open-${wd}`} defaultChecked={!!h} />{DAYS[i]}</label>
                  <input type="time" name={`from-${wd}`} className="p-in" defaultValue={h?.from ?? "07:00"} aria-label={`${DAYS[i]}: abre`} />
                  <span className="p-muted">a</span>
                  <input type="time" name={`to-${wd}`} className="p-in" defaultValue={h?.to ?? "23:00"} aria-label={`${DAYS[i]}: cierra`} />
                </li>
              );
            })}
          </ul>
        </Section>

        <Section id="tarifas" title="Tarifas" hint="Precio por renta de cancha según la franja y la duración." action={saveRates} readOnly={p.readOnly}>
          <ul className="p-rates">
            {p.rates.map((r) => (
              <li key={r.id}>
                <input type="hidden" name="rateId" value={r.id} />
                <div><b>{r.name}</b><small>{r.weekdays.length === 7 ? "Todos los días" : r.weekdays.map((d) => SHORT[d]).join(", ")}, {r.from} a {r.to}, {r.minutes} min</small></div>
                <span className="p-money">$<input name={`price-${r.id}`} inputMode="decimal" className="p-in w-24" defaultValue={r.price} aria-label={`Precio de ${r.name}`} /></span>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="canchas" title="Canchas" hint="Desactiva una cancha para mantenimiento largo; para unas horas usa «Bloquear cancha»." action={saveCourts} readOnly={p.readOnly}>
          <ul className="p-courts">
            {p.courts.map((c) => (
              <li key={c.id}>
                <input type="hidden" name="courtId" value={c.id} />
                <Field label="Nombre"><input name={`label-${c.id}`} className="p-in w-28" defaultValue={c.label} /></Field>
                <label className="p-chk"><input type="checkbox" name={`active-${c.id}`} defaultChecked={c.is_active} />Disponible</label>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="textos" title="Textos de WhatsApp" hint="Borradores que recepción revisa y envía a mano. Usa {nombre}, {fecha}, {hora}, {folio}, {vence}, {anticipo} y {motivo}." action={saveTemplates} readOnly={p.readOnly}>
          {(Object.keys(tpl) as TemplateKey[]).map((k) => (
            <div key={k} className="p-tpl">
              <Field label={TEMPLATE_LABEL[k]}><textarea name={k} rows={3} className="p-in" value={tpl[k]} onChange={(e) => setTpl({ ...tpl, [k]: e.target.value })} /></Field>
              <p className="p-bubble">{fillTemplate(tpl[k], { ...SAMPLE, club: name })}</p>
            </div>
          ))}
        </Section>
      </div>
    </div>
  );
}
