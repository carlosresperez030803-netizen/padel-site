import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { Ball } from "@/components/ball";
import { requireStaff } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { capitalizeFirst, money, todayIn, zonedDayRange } from "@/lib/format";
import { signOut } from "./login/actions";
import { AgendaGrid, type AgendaBooking } from "./agenda-grid";
import { AutoRefresh } from "../f/[token]/auto-refresh";

export const metadata: Metadata = { title: "Panel del club", robots: { index: false, follow: false } };

export default function PanelPage({ searchParams }: PageProps<"/panel">) {
  return (
    <div className="panel">
      <Suspense fallback={<p className="p-6 text-sm text-[#9aa6ab]">Cargando…</p>}>
        <Panel searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Panel({ searchParams }: { searchParams: PageProps<"/panel">["searchParams"] }) {
  await io(); // Sesión y agenda dependen de la hora actual: siempre por solicitud.
  const staff = await requireStaff();
  const tz = staff.club.timezone;
  const sp = await searchParams;
  const tab = sp.t === "caja" ? "caja" : "agenda";
  const date = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : todayIn(tz);
  const { start, end } = zonedDayRange(date, tz);
  const supabase = await createClient();
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();

  // RLS limita todo al club del usuario; el filtro por club_id solo acota la consulta.
  const [{ data: courts }, { data: hours }, { data: bookings }, { data: settings }, { data: todayPayments }] = await Promise.all([
    supabase.from("courts").select("id, label, is_active").eq("club_id", staff.club.id).order("assign_order"),
    supabase.from("opening_hours").select("opens_at, closes_at").eq("club_id", staff.club.id).eq("weekday", weekday),
    supabase
      .from("bookings")
      .select("id, court_id, folio, status, payment_status, starts_at, ends_at, player_name, player_phone, price_cents, deposit_cents, deposit_due_at, hold_expires_at, channel, created_at, payments(id, kind, method, amount_cents, reverses_payment_id, reason, created_at, created_by)")
      .eq("club_id", staff.club.id)
      .gte("starts_at", start)
      .lt("starts_at", end)
      .neq("status", "released")
      .order("starts_at"),
    supabase.from("club_settings").select("undo_seconds").eq("club_id", staff.club.id).single(),
    supabase.from("payments").select("method, amount_cents").eq("club_id", staff.club.id).gte("created_at", start).lt("created_at", end),
  ]);

  const list = (bookings ?? []) as AgendaBooking[];
  const active = list.filter((b) => ["reserved", "confirmed", "in_review", "displaced", "completed"].includes(b.status));
  const dayTitle = capitalizeFirst(
    new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", weekday: "long", day: "numeric", month: "short" })
      .format(new Date(`${date}T12:00:00Z`)).replace(",", ""),
  ) + ".";
  const shift = (n: number) => {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const isToday = date === todayIn(tz);

  // Horario visible: apertura y cierre del día (horas completas).
  const toH = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;
  const dayOpens = Math.floor(Math.min(...(hours ?? []).map((h) => toH(h.opens_at)), 24));
  const closes = Math.ceil(Math.max(...(hours ?? []).map((h) => (toH(h.closes_at) <= toH(h.opens_at) ? 24 : toH(h.closes_at))), 0)) || 24;
  // Como en la maqueta, la agenda arranca en la tarde (lo más ocupado) salvo que haya reservas antes o se pida el día completo.
  const hourIn = (iso: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));
  const earliest = Math.min(...list.map((b) => hourIn(b.starts_at)), 16);
  const fullDay = sp.dia === "1";
  const opens = fullDay ? dayOpens : Math.max(dayOpens, Math.min(earliest, closes - 1));

  return (
    <>
      <AutoRefresh seconds={20} />
      <header className="p-hdr">
        <div className="p-logo"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        <div className="flex items-center gap-3">
          <span className="p-loc"><span className="hidden sm:inline">{staff.club.name} · </span>{staff.role === "owner" ? "Propietario" : "Recepción"}</span>
          <form action={signOut}><button className="mp">Salir</button></form>
        </div>
      </header>
      <nav className="p-tabs" role="tablist">
        <Link role="tab" aria-selected={tab === "agenda"} href={`/panel?d=${date}`}>Agenda</Link>
        <Link role="tab" aria-selected={tab === "caja"} href={`/panel?t=caja&d=${date}`}>Caja</Link>
      </nav>

      <main className="mx-auto max-w-3xl px-[18px] pb-10">
        <div className="my-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link href={`/panel?${tab === "caja" ? "t=caja&" : ""}d=${shift(-1)}`} className="mp grid place-items-center" aria-label="Día anterior">‹</Link>
            <h1 className="p-title">{tab === "caja" ? "Caja" : dayTitle}</h1>
            <Link href={`/panel?${tab === "caja" ? "t=caja&" : ""}d=${shift(1)}`} className="mp grid place-items-center" aria-label="Día siguiente">›</Link>
            {!isToday && <Link href={`/panel${tab === "caja" ? "?t=caja" : ""}`} className="text-sm text-[#d4f53c] underline">Hoy</Link>}
          </div>
          <span className="p-muted shrink-0 text-[13px]">{active.length} reservas</span>
        </div>

        {tab === "agenda" ? (
          <AgendaGrid
            courts={courts ?? []}
            bookings={list}
            timeZone={tz}
            opens={opens}
            closes={closes}
            fullDayHref={opens > dayOpens ? `/panel?d=${date}&dia=1` : null}
            currentUserId={staff.userId}
            undoSeconds={settings?.undo_seconds ?? 30}
          />
        ) : (
          <Caja dayTitle={dayTitle} bookings={active} payments={todayPayments ?? []} />
        )}
      </main>
    </>
  );
}

const METHOD_LABEL: Record<string, string> = { transfer: "Transferencia", cash: "Efectivo en mostrador", card: "Terminal" };

function Caja({ dayTitle, bookings, payments }: {
  dayTitle: string;
  bookings: AgendaBooking[];
  payments: { method: string; amount_cents: number }[];
}) {
  const cobrado = payments.reduce((s, p) => s + p.amount_cents, 0);
  const porCobrar = bookings.reduce((s, b) => s + b.price_cents - b.payments.reduce((t, p) => t + p.amount_cents, 0), 0);
  const anticiposPend = bookings.filter((b) => b.status === "reserved").length;
  const byMethod = ["transfer", "cash", "card"].map((m) => ({
    m,
    v: payments.filter((p) => p.method === m).reduce((s, p) => s + p.amount_cents, 0),
  }));
  return (
    <>
      <p className="p-muted -mt-2 mb-2 text-sm">{dayTitle}</p>
      <div className="p-kpi">
        <div><small>Cobrado hoy</small><b>{money(cobrado)}</b></div>
        <div><small>Por cobrar</small><b>{money(porCobrar)}</b></div>
        <div><small>Reservas</small><b>{bookings.length}</b></div>
        <div><small>Esperando anticipo</small><b>{anticiposPend}</b></div>
      </div>
      <p className="mt-4 mb-1.5 font-bold">Hoy por forma de pago</p>
      {byMethod.map(({ m, v }) => (
        <div key={m} className="p-cup">
          <div><b>{METHOD_LABEL[m]}</b><span>{money(v)}</span></div>
          <i><em style={{ width: `${cobrado > 0 ? Math.max(0, (v / cobrado) * 100) : 0}%` }} /></i>
        </div>
      ))}
      <p className="p-muted mt-4 text-[13px]">El corte del día con lo declarado por recepción y sus diferencias (P58) llega en el siguiente bloque.</p>
    </>
  );
}
