// Formatos en español de México. El dinero viaja en centavos enteros.

export function money(cents: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function timeIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone, hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(iso));
}

export function dateIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone, weekday: "long", day: "numeric", month: "long",
  }).format(new Date(iso));
}

export function dateTimeIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone, weekday: "short", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(iso));
}

/** Próximos `n` días como fechas locales del club (YYYY-MM-DD). */
export function nextDays(timeZone: string, n: number, from = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const wk = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short" });
  const mo = new Intl.DateTimeFormat("es-MX", { timeZone, month: "long", year: "numeric" });
  const lg = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "long", day: "numeric", month: "short" });
  const days: { date: string; weekday: string; day: number; month: string; long: string }[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(from.getTime() + i * 86_400_000);
    const date = fmt.format(d);
    days.push({
      date,
      weekday: wk.format(d).replace(".", ""),
      day: Number(date.slice(8)),
      month: mo.format(d).replace(" de ", " "), // «diciembre 2026»
      long: capitalizeFirst(lg.format(d).replace(",", "")) + ".", // «Lunes 14 de dic.»
    });
  }
  return days;
}

/** Teléfono mexicano de 10 dígitos → +52XXXXXXXXXX. Devuelve null si no es válido. */
export function normalizeMxPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+52${digits}`;
  if (digits.length === 12 && digits.startsWith("52")) return `+${digits}`;
  return null;
}

/** Inicio y fin (UTC, ISO) de un día local del club. */
export function zonedDayRange(date: string, timeZone: string) {
  const offsetAt = (d: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(d);
    const tz = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const m = tz.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    if (!m) return 0;
    const sign = m[1] === "-" ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  };
  const noonUtc = new Date(`${date}T12:00:00Z`);
  const offset = offsetAt(noonUtc); // minutos respecto a UTC
  const start = new Date(new Date(`${date}T00:00:00Z`).getTime() - offset * 60_000);
  const end = new Date(start.getTime() + 86_400_000);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function todayIn(timeZone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function capitalizeFirst(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Desfase de la zona del club en esa fecha, como «-06:00», para armar horas locales en ISO. */
export function utcOffsetOn(date: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(new Date(`${date}T12:00:00Z`));
  const m = (parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT").match(/GMT([+-])(\d{2}):?(\d{2})?/);
  return m ? `${m[1]}${m[2]}:${m[3] ?? "00"}` : "+00:00";
}
