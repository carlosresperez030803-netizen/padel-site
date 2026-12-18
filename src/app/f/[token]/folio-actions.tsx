"use client";

import { useState, useTransition } from "react";
import { releaseHold } from "./actions";

// Un dato para transferir, con su botón de copiar (CLABE, monto, concepto).
export function CopyRow({ label, value, shown }: { label: string; value: string; shown?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch { /* sin permiso de portapapeles: el dato sigue visible para copiarlo a mano */ }
  }
  return (
    <li className="f-copy">
      <span>{label}</span>
      <b className="tabular-nums">{shown ?? value}</b>
      <button type="button" onClick={copy} aria-label={`Copiar ${label}`}>{done ? "Copiado" : "Copiar"}</button>
    </li>
  );
}

// Soltar la cancha apartada: pide confirmación en el mismo lugar, sin ventanas emergentes.
export function ReleaseHold({ token }: { token: string }) {
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!ask) {
    return <button type="button" className="f-quiet" onClick={() => setAsk(true)}>Ya no la necesito, liberar la cancha</button>;
  }
  return (
    <div className="f-confirm" role="group" aria-label="Confirmar liberar la cancha">
      <p>¿Liberamos la cancha? Alguien más podrá apartarla y este folio quedará cancelado.</p>
      <div>
        <button type="button" className="f-danger" disabled={pending}
          onClick={() => start(async () => { const r = await releaseHold(token); if (r.error) setError(r.error); })}>
          {pending ? "Liberando…" : "Sí, liberar"}
        </button>
        <button type="button" className="f-quiet" disabled={pending} onClick={() => { setAsk(false); setError(null); }}>No, la conservo</button>
      </div>
      {error && <p className="d-alert" role="alert">{error}</p>}
    </div>
  );
}
