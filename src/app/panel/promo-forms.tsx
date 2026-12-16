"use client";

import { useActionState, useState, useTransition } from "react";
import { savePromotion, setPromotionActive } from "./promo-actions";

const DAYS: [number, string][] = [[1, "Lun"], [2, "Mar"], [3, "Mié"], [4, "Jue"], [5, "Vie"], [6, "Sáb"], [0, "Dom"]];

export function PromoForm({ today }: { today: string }) {
  const [state, run, pending] = useActionState(savePromotion, null);
  const [kind, setKind] = useState<"schedule" | "code">("schedule");
  const [off, setOff] = useState<"percent" | "amount">("percent");
  return (
    <form action={run} className="p-promo-form" key={state?.ok ? state.message : "form"}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="off" value={off} />
      <div className="p-seg" role="group" aria-label="Tipo de promoción">
        <button type="button" aria-pressed={kind === "schedule"} onClick={() => setKind("schedule")}>Por horario</button>
        <button type="button" aria-pressed={kind === "code"} onClick={() => setKind("code")}>Con código</button>
      </div>
      <p className="p-muted">{kind === "schedule"
        ? "Se aplica sola a toda reserva que empiece en esos días y horas: web, recepción y turnos fijos. Sirve para llenar horas flojas."
        : "El jugador escribe el código al reservar y se descuenta de la renta antes del anticipo. Para redes, convenios o clientes frecuentes."}</p>
      <div className="p-fx-grid">
        <label className="p-field"><span>Nombre</span><input name="name" required minLength={2} maxLength={60} className="p-in" placeholder={kind === "schedule" ? "Mañanas entre semana" : "Promo Instagram"} /></label>
        {kind === "code" && <label className="p-field"><span>Código</span><input name="code" required pattern="[A-Za-z0-9]{3,20}" maxLength={20} className="p-in p-upper" placeholder="JAULA20" /></label>}
        <label className="p-field"><span>Descuento</span>
          <div className="p-promo-off">
            <input name="value" type="number" required min={1} max={off === "percent" ? 90 : 100000} step={1} className="p-in" placeholder={off === "percent" ? "20" : "100"} />
            <select className="p-in" value={off} onChange={(e) => setOff(e.target.value as "percent" | "amount")} aria-label="Tipo de descuento">
              <option value="percent">%</option><option value="amount">pesos</option>
            </select>
          </div>
        </label>
        {kind === "schedule" && <>
          <label className="p-field"><span>Desde</span><input name="from" type="time" step={1800} defaultValue="07:00" required className="p-in" /></label>
          <label className="p-field"><span>Hasta</span><input name="to" type="time" step={1800} defaultValue="12:00" required className="p-in" /></label>
        </>}
        <label className="p-field"><span>Válida desde</span><input name="validFrom" type="date" min={today} className="p-in" /></label>
        <label className="p-field"><span>Válida hasta</span><input name="validUntil" type="date" min={today} className="p-in" /></label>
        {kind === "code" && <label className="p-field"><span>Máximo de usos</span><input name="maxUses" type="number" min={1} max={100000} className="p-in" placeholder="Sin límite" /></label>}
      </div>
      {kind === "schedule" ? (
        <fieldset className="p-promo-days"><legend>Días</legend>
          {DAYS.map(([v, n]) => <label key={v}><input type="checkbox" name="weekdays" value={v} defaultChecked={v >= 1 && v <= 5} />{n}</label>)}
        </fieldset>
      ) : (
        <label className="p-promo-check"><input type="checkbox" name="oncePerPhone" defaultChecked /> Una vez por celular</label>
      )}
      <div className="p-cfg-save">
        {state && <span role="status" className={state.ok ? "ok" : "err"}>{state.message}</span>}
        <button className="p-cta" disabled={pending}>{pending ? "Guardando…" : "Crear promoción"}</button>
      </div>
    </form>
  );
}

export function PromoToggle({ id, active, name }: { id: string; active: boolean; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="mp" disabled={pending} onClick={() => {
      if (!active || confirm(`¿Pausar «${name}»? Deja de aplicarse en reservas nuevas; las que ya la usaron no cambian.`)) {
        start(async () => { await setPromotionActive({ id, active: !active }); });
      }
    }}>{active ? "Pausar" : "Reactivar"}</button>
  );
}
