import Link from "next/link";
import { Ball } from "./ball";

// Cancha de pádel vista desde arriba (20 × 10 m): red al centro, líneas de saque a 6.95 m.
export function Court() {
  return (
    <svg className="d-court" viewBox="0 0 200 100" aria-hidden="true">
      <rect x="1" y="1" width="198" height="98" rx="2" />
      <line x1="30.5" y1="1" x2="30.5" y2="99" />
      <line x1="169.5" y1="1" x2="169.5" y2="99" />
      <line x1="30.5" y1="50" x2="169.5" y2="50" />
      <line className="net" x1="100" y1="-4" x2="100" y2="104" />
    </svg>
  );
}

/** Portada del club: es la vista general para jugadores; el organizador entra desde aquí al panel. */
export function ClubHero({ slug, name, city, title, lead }: { slug?: string; name: string; city: string | null; title?: string; lead?: string }) {
  return (
    <header className="d-hero">
      <a href="#reservar" className="skip">Saltar a reservar</a>
      <Court />
      <div className="d-hero-in">
        <div className="d-hero-top">
          <div className="d-logo"><Ball color="#fff" line="var(--brand)" /><b>{name}</b></div>
          <Link href={slug ? `/panel?club=${slug}` : "/panel"} className="d-org" prefetch={false}>Soy organizador</Link>
        </div>
        {title && <h1 className="d-hero-h">{title}</h1>}
        {(lead || city) && <p className="d-hero-p">{lead ?? city}</p>}
      </div>
    </header>
  );
}

/** Pasos de la reserva: horario, datos y folio. */
export function Steps({ current }: { current: 1 | 2 | 3 }) {
  const steps = ["Horario", "Tus datos", "Folio"];
  return (
    <ol className="d-steps">
      {steps.map((s, i) => (
        <li key={s} aria-current={current === i + 1 ? "step" : undefined} data-done={current > i + 1 || undefined}>
          <span>{current > i + 1 ? "✓" : i + 1}</span>{s}
        </li>
      ))}
    </ol>
  );
}
