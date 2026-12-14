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
  const days: { date: string; weekday: string; day: number }[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(from.getTime() + i * 86_400_000);
    const date = fmt.format(d);
    days.push({ date, weekday: wk.format(d).replace(".", ""), day: Number(date.slice(8)) });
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
