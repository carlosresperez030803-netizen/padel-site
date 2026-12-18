import type { Metadata } from "next";
import Link from "next/link";
import { LinkPending } from "./link-pending";
import { Suspense } from "react";
import { cacheLife, io } from "next/cache";
import { Ball } from "@/components/ball";
import { requireStaff } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { capitalizeFirst, money, todayIn, utcOffsetOn, zonedDayRange } from "@/lib/format";
import { signOut } from "./login/actions";
import { AgendaGrid, type AgendaBooking } from "./agenda-grid";
import { CashClose, type CashLine } from "./cash-close";
import { BlockForm } from "./block-form";
import { Notices } from "./notices";
import { loadNotices } from "./notices-data";
import { AutoRefresh } from "@/components/auto-refresh";
import { METHOD_LABEL } from "@/lib/labels";
import { Occupancy, weekOf } from "./occupancy";
import { Config } from "./config";
import { Account } from "./account";
import { Reports } from "./reports";
import { FixedSlotsPanel } from "./fixed-slots";
import { PromotionsPanel } from "./promotions";
import { ClassesPanel, TournamentsPanel } from "./activities";

export const metadata: Metadata = { title: "Panel del club", robots: { index: false, follow: false } };

export default function PanelPage({ searchParams }: PageProps<"/panel">) {
  return (
    <div className="panel">
      <Suspense fallback={<PanelSkeleton />}>
        <Panel searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// Esqueleto con la forma del panel mientras llega la primera carga.
function PanelSkeleton() {
  return (
    <div className="p-skel" aria-busy="true" aria-label="Cargando el panel">
      <i className="p-skel-hdr" />
      <i className="p-skel-tabs" />
      <i className="p-skel-title" />
      <div className="p-skel-row"><i /><i /><i /></div>
      <i className="p-skel-grid" />
    </div>
  );
}

async function Panel({ searchParams }: { searchParams: PageProps<"/panel">["searchParams"] }) {
  // Privada (por usuario, nunca en caché del servidor): así las pestañas se pueden precargar
  // con los datos de esta sesión y abrir al instante. AutoRefresh y las acciones la renuevan.
  "use cache: private";
  cacheLife({ stale: 30, revalidate: 30, expire: 300 });
  await io(); // Sesión y agenda dependen de la hora actual: siempre por solicitud.
  const staff = await requireStaff();
  const tz = staff.club.timezone;
  const sp = await searchParams;
  const plan = staff.club.plan;
  const hasClasses = plan !== "directa";
  const hasTournaments = plan === "arena";
  const hasReports = plan !== "directa" && staff.role === "owner";
  const hasPromos = hasReports;
  const tab =
    sp.t === "caja" ? "caja" : sp.t === "ocupacion" ? "ocupacion" : sp.t === "config" ? "config" : sp.t === "fijos" ? "fijos"
    : sp.t === "clases" && hasClasses ? "clases" : sp.t === "torneo" && hasTournaments ? "torneo" : sp.t === "reportes" && hasReports ? "reportes" : sp.t === "promos" && hasPromos ? "promos" : "agenda";
  const noDayNav = tab === "config" || tab === "clases" || tab === "torneo" || tab === "reportes" || tab === "fijos" || tab === "promos";
  const tq = tab === "agenda" ? "" : `t=${tab}&`;
  const date = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : todayIn(tz);
  const { start, end } = zonedDayRange(date, tz);
  const supabase = await createClient();
  const fixedCountQuery = supabase.from("fixed_slots").select("id", { count: "exact", head: true }).eq("club_id", staff.club.id).eq("status", "requested");
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  // Deja al día retenciones y apartados vencidos antes de mostrar la agenda.
  if (tab === "agenda" || tab === "caja" || tab === "ocupacion") await supabase.rpc("sweep_club", { p_club_id: staff.club.id });

  // RLS limita todo al club del usuario; el filtro por club_id solo acota la consulta.
  const [{ count: fixedCount }, { data: courts }, { data: hours }, { data: bookings }, { data: settings }, { data: cash }, { data: close }] = await Promise.all([
    fixedCountQuery,
    supabase.from("courts").select("id, label, is_active, venue_id").eq("club_id", staff.club.id).order("assign_order"),
    supabase.from("opening_hours").select("opens_at, closes_at").eq("club_id", staff.club.id).eq("weekday", weekday),
    supabase
      .from("bookings")
      .select("id, court_id, folio, status, payment_status, starts_at, ends_at, player_name, player_phone, price_cents, extras_cents, deposit_cents, deposit_due_at, hold_expires_at, channel, created_at, status_reason, payments(id, kind, method, amount_cents, reverses_payment_id, reason, created_at, created_by)")
      .eq("club_id", staff.club.id)
      .lt("starts_at", end)
      .gt("ends_at", start)
      .not("status", "in", "(released,expired,cancelled)")
      .order("starts_at"),
    supabase.from("club_settings").select("undo_seconds, whatsapp_templates, slot_granularity_minutes, allowed_durations_minutes").eq("club_id", staff.club.id).single(),
    supabase.rpc("get_cash_day", { p_club_id: staff.club.id, p_date: date }),
    supabase.from("cash_closes").select("closed_at, note").eq("club_id", staff.club.id).eq("business_date", date).maybeSingle(),
  ]);

  const fixedRequests = fixedCount ?? 0;
  const list = (bookings ?? []) as AgendaBooking[];
  const notices = tab === "agenda" ? await loadNotices(supabase, staff.club, settings?.whatsapp_templates) : [];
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
  const open = hours ?? [];
  const dayOpens = open.length ? Math.floor(Math.min(...open.map((h) => toH(h.opens_at)))) : 7;
  const closes = open.length ? Math.ceil(Math.max(...open.map((h) => (toH(h.closes_at) <= toH(h.opens_at) ? 24 : toH(h.closes_at))))) : 23;
  // Como en la maqueta, la agenda arranca en la tarde (lo más ocupado) salvo que haya reservas antes o se pida el día completo.
  const hourIn = (iso: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));
  const earliest = Math.min(...list.filter((b) => Date.parse(b.starts_at) >= Date.parse(start)).map((b) => hourIn(b.starts_at)), 16);
  const fullDay = sp.dia === "1";
  const opens = fullDay ? dayOpens : Math.max(dayOpens, Math.min(earliest, closes - 1));

  return (
    <>
      {tab !== "reportes" && <AutoRefresh seconds={20} />}
      <div className="p-shell">
      {/* PC: barra lateral. Celular y iPad: encabezado y pestañas arriba. */}
      <aside className="p-side" aria-label="Menú del panel">
        <div className="p-logo"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        <p className="p-muted mt-1 text-sm">{staff.club.name} · plan {plan === "directa" ? "Directa" : plan === "club" ? "Club" : "Arena"}</p>
        <nav className="mt-6 grid gap-1" role="tablist" aria-orientation="vertical">
          <Link role="tab" aria-selected={tab === "agenda"} prefetch href={`/panel?d=${date}`} className="p-side-link"><Icon d="M4 5h16v15H4zM4 10h16M9 3v4M15 3v4" />Agenda<LinkPending /></Link>
          <Link role="tab" aria-selected={tab === "caja"} prefetch href={`/panel?t=caja&d=${date}`} className="p-side-link"><Icon d="M3 7h18v12H3zM3 11h18M7 15h4" />Caja<LinkPending /></Link>
          <Link role="tab" aria-selected={tab === "ocupacion"} prefetch href={`/panel?t=ocupacion&d=${date}`} className="p-side-link"><Icon d="M4 20V10M10 20V4M16 20v-7M22 20H2" />Ocupación<LinkPending /></Link>
          <Link role="tab" aria-selected={tab === "fijos"} prefetch href="/panel?t=fijos" className="p-side-link"><Icon d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" />Turnos fijos{fixedRequests > 0 && <span className="p-badge">{fixedRequests}</span>}<LinkPending /></Link>
          {hasClasses && <Link role="tab" aria-selected={tab === "clases"} prefetch href="/panel?t=clases" className="p-side-link"><Icon d="M12 3l9 5-9 5-9-5 9-5zM7 10.5V16c3 2 7 2 10 0v-5.5" />Clases<LinkPending /></Link>}
          {hasTournaments && <Link role="tab" aria-selected={tab === "torneo"} prefetch href="/panel?t=torneo" className="p-side-link"><Icon d="M8 4h8v4a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 12v5M8 20h8" />Torneo<LinkPending /></Link>}
          {hasPromos && <Link role="tab" aria-selected={tab === "promos"} href="/panel?t=promos" className="p-side-link"><Icon d="M20 12l-8 8-9-9V3h8zM7.5 7.5h.01" />Promociones<LinkPending /></Link>}
          {hasReports && <Link role="tab" aria-selected={tab === "reportes"} href="/panel?t=reportes" className="p-side-link"><Icon d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7M9 9h3" />Reportes<LinkPending /></Link>}
          <Link role="tab" aria-selected={tab === "config"} href="/panel?t=config" className="p-side-link"><Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4" />Configuración<LinkPending /></Link>
        </nav>
        <div className="mt-auto grid gap-2">
          <span className="p-loc">{staff.role === "owner" ? "Propietario" : "Recepción"}</span>
          <form action={signOut}><button className="mp w-full">Salir</button></form>
        </div>
      </aside>
      <div className="min-w-0">
      <header className="p-hdr lg:hidden">
        <div className="p-logo"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        <div className="flex items-center gap-3">
          <span className="p-loc"><span className="hidden sm:inline">{staff.club.name} · </span>{plan === "directa" ? "Directa" : plan === "club" ? "Club" : "Arena"} · {staff.role === "owner" ? "Dueño" : "Recepción"}</span>
          <form action={signOut}><button className="mp">Salir</button></form>
        </div>
      </header>
      <nav className="p-tabs lg:hidden" role="tablist">
        <Link role="tab" aria-selected={tab === "agenda"} prefetch href={`/panel?d=${date}`}>Agenda<LinkPending /></Link>
        <Link role="tab" aria-selected={tab === "caja"} prefetch href={`/panel?t=caja&d=${date}`}>Caja<LinkPending /></Link>
        <Link role="tab" aria-selected={tab === "ocupacion"} prefetch href={`/panel?t=ocupacion&d=${date}`}>Ocupación<LinkPending /></Link>
        <Link role="tab" aria-selected={tab === "fijos"} prefetch href="/panel?t=fijos">Fijos{fixedRequests > 0 && <span className="p-badge">{fixedRequests}</span>}<LinkPending /></Link>
        {hasClasses && <Link role="tab" aria-selected={tab === "clases"} prefetch href="/panel?t=clases">Clases<LinkPending /></Link>}
        {hasTournaments && <Link role="tab" aria-selected={tab === "torneo"} prefetch href="/panel?t=torneo">Torneo<LinkPending /></Link>}
        {hasPromos && <Link role="tab" aria-selected={tab === "promos"} href="/panel?t=promos">Promos<LinkPending /></Link>}
        {hasReports && <Link role="tab" aria-selected={tab === "reportes"} href="/panel?t=reportes">Reportes<LinkPending /></Link>}
        <Link role="tab" aria-selected={tab === "config"} href="/panel?t=config">Ajustes<LinkPending /></Link>
      </nav>

      <main className="p-main">
        {noDayNav ? <h1 className="p-title my-4">{tab === "config" ? "Configuración del club" : tab === "clases" ? "Clases" : tab === "reportes" ? "Reportes" : tab === "fijos" ? "Turnos fijos" : tab === "promos" ? "Promociones" : "Torneo"}</h1> : (
        <div className="my-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link href={`/panel?${tq}d=${shift(tab === "ocupacion" ? -7 : -1)}`} className="mp grid place-items-center" aria-label="Día anterior">‹<LinkPending /></Link>
            <h1 className="p-title">{tab === "ocupacion" ? weekTitle(date) : dayTitle}</h1>
            <Link href={`/panel?${tq}d=${shift(tab === "ocupacion" ? 7 : 1)}`} className="mp grid place-items-center" aria-label="Día siguiente">›<LinkPending /></Link>
            {!isToday && <Link href={`/panel${tab === "agenda" ? "" : `?t=${tab}`}`} className="text-sm text-[#d4f53c] underline">Hoy</Link>}
          </div>
          {tab !== "ocupacion" && <span className="p-muted shrink-0 text-[13px]">{active.length} reservas</span>}
        </div>
        )}

        {tab === "agenda" && <DayStats list={list} active={active} lines={(cash ?? []) as CashLine[]} courts={(courts ?? []).filter((c) => c.is_active).length} openHours={closes - dayOpens} />}

        {tab === "agenda" ? (
          <AgendaGrid
            isToday={isToday}
            reception={{
              venueId: courts?.[0]?.venue_id ?? "",
              durations: settings?.allowed_durations_minutes ?? [60, 90],
              granularity: settings?.slot_granularity_minutes ?? 30,
              utcOffset: utcOffsetOn(date, tz),
              date,
              clubName: staff.club.name,
            }}
            aside={
              <>
                <Notices groups={notices} />
                <div className="mb-3 flex justify-end lg:block">
                  <BlockForm key={date} courts={(courts ?? []).filter((c) => c.is_active)} date={date} utcOffset={utcOffsetOn(date, tz)} />
                </div>
              </>
            }
            courts={courts ?? []}
            bookings={list}
            timeZone={tz}
            dayStart={start}
            dayEnd={end}
            opens={opens}
            closes={closes}
            fullDayHref={opens > dayOpens ? `/panel?d=${date}&dia=1` : null}
            currentUserId={staff.userId}
            undoSeconds={settings?.undo_seconds ?? 30}
          />
        ) : tab === "config" ? (
          <Config clubId={staff.club.id} isOwner={staff.role === "owner"} plan={plan} account={<Account staff={staff} />} />
        ) : tab === "clases" ? (
          <ClassesPanel club={{ id: staff.club.id, name: staff.club.name, timezone: tz }} isOwner={staff.role === "owner"} />
        ) : tab === "fijos" ? (
          <FixedSlotsPanel clubId={staff.club.id} timeZone={tz} clubName={staff.club.name} />
        ) : tab === "promos" ? (
          <PromotionsPanel clubId={staff.club.id} timeZone={tz} />
        ) : tab === "reportes" ? (
          <Reports clubId={staff.club.id} timeZone={tz} plan={plan} sp={sp} today={todayIn(tz)} />
        ) : tab === "torneo" ? (
          <TournamentsPanel club={{ id: staff.club.id, name: staff.club.name, timezone: tz }} isOwner={staff.role === "owner"} />
        ) : tab === "ocupacion" ? (
          <Occupancy clubId={staff.club.id} timeZone={tz} date={date} />
        ) : (
          <Caja
            clubId={staff.club.id}
            date={date}
            canClose={date <= todayIn(tz)}
            bookings={active}
            lines={(cash ?? []) as CashLine[]}
            closed={close ? { at: `${new Intl.DateTimeFormat("es-MX", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(new Date(close.closed_at))}`, note: close.note } : null}
          />
        )}
      </main>
      </div>
      </div>
    </>
  );
}


// P58: corte del día. Lo cobrado sale de los movimientos del día (zona del club), no de la fecha del partido.
function Caja({ clubId, date, canClose, bookings, lines, closed }: {
  clubId: string;
  date: string;
  canClose: boolean;
  bookings: AgendaBooking[];
  lines: CashLine[];
  closed: { at: string; note: string | null } | null;
}) {
  const sum = (f: (l: CashLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  const cobrado = sum((l) => l.expected_cents);
  const pendientes = bookings
    .map((b) => ({ b, saldo: b.price_cents - b.payments.reduce((t, p) => t + p.amount_cents, 0) }))
    .filter((x) => x.saldo > 0);
  return (
    <>
      <div className="p-kpi">
        <div><small>Cobrado</small><b>{money(cobrado)}</b></div>
        <div><small>Por cobrar</small><b>{money(pendientes.reduce((s, x) => s + x.saldo, 0))}</b></div>
        <div><small>Anticipos recibidos</small><b>{money(sum((l) => l.deposit_cents))}</b></div>
        <div><small>Saldos cobrados</small><b>{money(sum((l) => l.balance_cents))}</b></div>
      </div>

      <div className="p-two">
      <div>
      <p className="mt-4 mb-1.5 font-bold">Por forma de pago</p>
      {lines.map((l) => (
        <div key={l.method} className="p-cup">
          <div><b>{METHOD_LABEL[l.method]}</b><span>{money(l.expected_cents)}</span></div>
          <i><em style={{ width: `${cobrado > 0 ? Math.max(0, (l.expected_cents / cobrado) * 100) : 0}%` }} /></i>
          <div className="!text-xs"><span>Anticipos {money(l.deposit_cents)} · Saldos {money(l.balance_cents)}</span></div>
        </div>
      ))}

      {pendientes.length > 0 && (
        <>
          <p className="mt-5 mb-1.5 font-bold">Saldos pendientes de este día</p>
          <ul className="p-rows">
            {pendientes.map(({ b, saldo }) => (
              <li key={b.id}><span>{b.player_name} · folio {b.folio}</span><b>{money(saldo)}</b></li>
            ))}
          </ul>
        </>
      )}

      </div>
      <div>
      {canClose ? (
        <CashClose key={date} clubId={clubId} date={date} lines={lines} closed={closed} />
      ) : (
        <p className="p-muted mt-4 text-sm">El corte se cierra el mismo día o después.</p>
      )}
      </div>
      </div>
    </>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// Lo que recepción quiere saber de un vistazo al abrir el día.
function DayStats({ list, active, lines, courts, openHours }: { list: AgendaBooking[]; active: AgendaBooking[]; lines: CashLine[]; courts: number; openHours: number }) {
  const booked = active.reduce((h, b) => h + (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 3_600_000, 0);
  const capacity = courts * Math.max(1, openHours);
  const pct = capacity > 0 ? Math.min(100, Math.round((booked / capacity) * 100)) : 0;
  const cobrado = lines.reduce((s, l) => s + l.expected_cents, 0);
  const porCobrar = active.reduce((s, b) => s + Math.max(0, b.price_cents - b.payments.reduce((t, p) => t + p.amount_cents, 0)), 0);
  const waiting = list.filter((b) => b.status === "reserved").length;
  return (
    <div className="p-stats">
      <div><small>Reservas</small><b>{active.length}</b></div>
      <div><small>Ocupación</small><b>{pct}%</b><i><em style={{ width: `${pct}%` }} /></i></div>
      <div><small>Cobrado hoy</small><b>{money(cobrado)}</b></div>
      <div><small>Por cobrar</small><b>{money(porCobrar)}</b></div>
      <div className={waiting ? "warn" : undefined}><small>Esperando anticipo</small><b>{waiting}</b></div>
    </div>
  );
}

function weekTitle(date: string) {
  const d = weekOf(date);
  const f = (x: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", ...o }).format(new Date(`${x}T12:00:00Z`));
  return `Semana del ${f(d[0], { day: "numeric" })} al ${f(d[6], { day: "numeric", month: "short" }).replace(".", "")}`;
}
