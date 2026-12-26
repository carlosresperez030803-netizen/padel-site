/* eslint-disable @next/next/no-img-element -- fotos del club en URL propia; la página no depende de su optimización */
import Link from "next/link";

// Identidad del club (D-18): el estilo es un diseño del producto que cualquier club puede elegir;
// la foto, las frases y la galería son del club. El funcionamiento de la reserva no cambia.

export type IdentityStyle = "comunidad" | "deportivo";
export type ClubIdentity = {
  style: IdentityStyle;
  heroImage: string | null;
  title: string | null;
  lead: string | null;
  note: string | null;
  instagram: string | null;
  gallery: { url: string; caption: string }[];
};

/** Convierte la fila de la base en la identidad que usa la página; ignora lo que no tenga forma válida. */
export function toIdentity(row: {
  style: string; hero_image_url: string | null; hero_title: string | null; hero_lead: string | null;
  hero_note: string | null; instagram: string | null; gallery: unknown;
} | null): ClubIdentity | null {
  if (!row || (row.style !== "comunidad" && row.style !== "deportivo")) return null;
  const gallery = Array.isArray(row.gallery)
    ? row.gallery.flatMap((g) => {
        const url = (g as { url?: unknown })?.url, caption = (g as { caption?: unknown })?.caption;
        return typeof url === "string" && url.startsWith("https://") ? [{ url, caption: typeof caption === "string" ? caption : "" }] : [];
      })
    : [];
  return { style: row.style, heroImage: row.hero_image_url, title: row.hero_title, lead: row.hero_lead, note: row.hero_note, instagram: row.instagram, gallery };
}

function Mark({ style }: { style: IdentityStyle }) {
  return style === "deportivo" ? (
    <svg width="38" height="38" viewBox="0 0 40 40" aria-hidden="true" className="id-mark">
      <circle cx="20" cy="20" r="19" className="id-ball" />
      <path d="M6 11c8 5 8 13 0 18M34 11c-8 5-8 13 0 18" fill="none" stroke="#fff" strokeWidth="2.4" />
    </svg>
  ) : (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" className="id-mark">
      <circle cx="20" cy="20" r="19" className="id-ink" />
      <circle cx="20" cy="20" r="15.5" fill="none" stroke="#fff" strokeWidth="1.5" />
      <path d="M9 25c3-9 19-9 22 0" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M13 25v-5M20 25v-8M27 25v-5" className="id-post" strokeWidth="2" />
    </svg>
  );
}

/** Encabezado y portada del club, con el gesto de su estilo: el arco o la letra deportiva. */
export function IdentityHero({ identity, slug, name, city, tagline, freeToday, myBookings = true }: {
  identity: ClubIdentity; slug: string; name: string; city: string | null; tagline: string | null; freeToday?: string | null;
  /** Solo los planes que incluyen «Mis reservas» muestran el botón. */
  myBookings?: boolean;
}) {
  const title = identity.title ?? tagline ?? "Reserva tu cancha";
  const top = (
    <header className="id-top">
      <Link href={`/${slug}`} className="id-logo" prefetch={false} aria-label={`${name}, inicio`}>
        <Mark style={identity.style} />
        <span><b>{name}</b>{city && <small>{city.split(",")[0]}</small>}</span>
      </Link>
      {myBookings && <Link href={`/${slug}/mis-reservas`} className="id-mine" prefetch={false}>Mis reservas</Link>}
    </header>
  );

  if (identity.style === "deportivo") {
    const lines = title.split("|").map((l) => l.trim()).filter(Boolean);
    return (
      <section className="id-hero">
        {identity.heroImage && <div className="id-photo"><img src={identity.heroImage} alt="" /></div>}
        <div className="id-ball-big" aria-hidden="true" />
        <div className="id-in">
          {top}
          <h1 className="id-display" aria-label={lines.join(" ")}>
            {lines.map((l) => <span key={l}>{l.startsWith("&") ? <><em>&amp;</em>{l.slice(1)}</> : l}</span>)}
          </h1>
          {identity.lead && <p className="id-lead">{identity.lead}</p>}
          <a href="#reservar" className="id-cta">Reserva tu cancha</a>
          {freeToday && <p className="id-today"><i />{freeToday}</p>}
        </div>
      </section>
    );
  }

  return (
    <section className="id-hero">
      {top}
      <div className="id-grid">
        {identity.heroImage && (
          <div className="id-arch">
            <img src={identity.heroImage} alt="" />
            {identity.note && <span className="id-note">{identity.note}</span>}
          </div>
        )}
        <div className="id-copy">
          <h1>{title.replace(/\|/g, " ")}</h1>
          {identity.lead && <p className="id-lead">{identity.lead}</p>}
          <a href="#reservar" className="id-cta">Reservar cancha</a>
          {freeToday && <p className="id-today"><i />{freeToday}</p>}
        </div>
      </div>
    </section>
  );
}

/** Lo que pasa en el club: la galería del estilo «comunidad» y el cierre del estilo «deportivo». */
export function IdentityClosing({ identity }: { identity: ClubIdentity }) {
  if (identity.style === "deportivo") {
    return (
      <section className="id-close" aria-label="Despedida">
        <p className="id-display" aria-hidden="true">See you on court</p>
        {identity.instagram && <a href={`https://instagram.com/${identity.instagram}`} rel="noopener" target="_blank">@{identity.instagram}</a>}
      </section>
    );
  }
  if (!identity.gallery.length) return null;
  return (
    <section className="id-wall" aria-labelledby="id-wall-t">
      <h2 id="id-wall-t">Así se vive el club</h2>
      {identity.instagram && <p>Síguenos en <a href={`https://instagram.com/${identity.instagram}`} rel="noopener" target="_blank">@{identity.instagram}</a>.</p>}
      <div className="id-polas">
        {identity.gallery.map((g) => (
          <figure key={g.url} className="id-pola"><img src={g.url} alt={g.caption} loading="lazy" /><figcaption>{g.caption}</figcaption></figure>
        ))}
      </div>
    </section>
  );
}

/** La reserva dicha como frase (estilo «comunidad»): se completa sola al elegir. */
export function BookingSentence({ day, minutes, hour, court }: { day: string; minutes: number; hour: string | null; court: string | null }) {
  return (
    <p className="id-frase" aria-live="polite">
      Queremos jugar <b>{day}</b> por <b>{minutes} minutos</b> a las <b className={hour ? "" : "id-empty"}>{hour ?? "¿qué hora?"}</b>
      {" "}en la <b className={court ? "" : "id-empty"}>{court ?? "¿cuál cancha?"}</b>
    </p>
  );
}
