"use client";

import { useState, useTransition } from "react";
import { markContacted } from "./actions";

// Borrador de WhatsApp (lo envía la persona) + «Contacto realizado» (P69, P81).
export function ContactActions({ bookingId, href, label, contacted }: {
  bookingId: string;
  href: string | null;
  label: string;
  contacted: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="mp grid place-items-center">{label}</a>
      ) : (
        <span className="p-muted text-xs">Sin WhatsApp registrado</span>
      )}
      {contacted ? (
        <span className="p-tag l">Contacto realizado</span>
      ) : (
        <button type="button" disabled={pending} className="mp"
          onClick={() => start(async () => {
            const r = await markContacted({ bookingId });
            setError(r.ok ? null : r.error);
          })}>
          {pending ? "Guardando…" : "Marcar contacto realizado"}
        </button>
      )}
      {error && <span role="alert" className="text-xs text-[#ffc6a8]">{error}</span>}
    </div>
  );
}
