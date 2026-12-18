import "server-only";

/**
 * Qué clubes muestra este sitio. Varios clubes pueden compartir una base de datos y tener
 * cada uno su propio dominio: SITE_CLUB_PREFIXES="prime-" deja ver solo prime-directa,
 * prime-club, etc. Sin la variable, el sitio muestra todos los clubes de la base (D-18:
 * es configuración del despliegue, no código por club).
 */
export function siteShowsClub(slug: string): boolean {
  const raw = process.env.SITE_CLUB_PREFIXES?.trim();
  if (!raw) return true;
  return raw.split(",").map((p) => p.trim()).filter(Boolean).some((p) => slug === p || slug.startsWith(p));
}
