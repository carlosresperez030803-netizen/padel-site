import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { requireStaff } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { dateIn, money, timeIn, todayIn, zonedDayRange } from "@/lib/format";
import { signOut } from "./login/actions";
import { BookingCard, type PanelBooking } from "./booking-card";
import { AutoRefresh } from "../f/[token]/auto-refresh";

export const metadata: Metadata = { title: "Agenda · Panel del club", robots: { index: false, follow: false } };

export default function PanelPage({ searchParams }: PageProps<"/panel">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-neutral-500">Cargando agenda…</p>}>
      <Agenda searchParams={searchParams} />
    </Suspense>
  );
}

const STATUS_LABEL: Record<string, string> = {
  hold: "En retención",
  reserved: "Apartada",
  confirmed: "Confirmada",
  displaced: "Desplazada",
  in_review: "En revisión",
  expired: "Vencida",
  cancelled: "Cancelada",
  completed: "Finalizada",
  no_show: "Inasistencia",
};

async function Agenda({ searchParams }: { searchParams: PageProps<"/panel">["searchParams"] }) {
  await io(); // Sesión y agenda dependen de la hora actual: siempre por solicitud.
  const staff = await requireStaff();
  const tz = staff.club.timezone;
  const sp = await searchParams;
  const date = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : todayIn(tz);
  const { start, end } = zonedDayRange(date, tz);
  const supabase = await createClient();

  // RLS limita todo al club del usuario; el filtro por club_id es solo para la consulta.
  const [{ data: courts }, { data: bookings }, { data: settings }] = await Promise.all([
    supabase.from("courts").select("id, label").eq("club_id", staff.club.id).eq("is_active", true).order("assign_order"),
    supabase
      .from("bookings")
      .select("id, court_id, folio, status, payment_status, starts_at, ends_at, player_name, player_phone, price_cents, deposit_cents, deposit_due_at, hold_expires_at, channel, payments(id, kind, method, amount_cents, reverses_payment_id, reason, created_at, created_by)")
      .eq("club_id", staff.club.id)
      .gte("starts_at", start)
      .lt("starts_at", end)
      .neq("status", "released")
      .order("starts_at"),
    supabase.from("club_settings").select("undo_seconds").eq("club_id", staff.club.id).single(),
  ]);

  const visible = withoutExpiredHolds(bookings ?? []);
  const prev = new Date(`${date}T12:00:00Z`); prev.setUTCDate(prev.getUTCDate() - 1);
  const next = new Date(`${date}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  const pendingCents = visible
    .filter((b) => ["reserved", "confirmed", "in_review"].includes(b.status))
    .reduce((sum, b) => sum + b.price_cents - b.payments.reduce((s, p) => s + p.amount_cents, 0), 0);

  return (
    <div className="min-h-dvh bg-[#f4f6f5] text-[#0f2a1e]" style={{ "--brand": staff.club.color } as React.CSSProperties}>
      <AutoRefresh seconds={20} />
      <header className="flex items-center justify-between border-b border-[#e3eae6] bg-white px-5 py-3">
        <div>
          <b className="text-lg font-extrabold">{staff.club.name}</b>
          <span className="ml-2 text-xs font-bold uppercase text-[#6b7a72]">{staff.role === "owner" ? "Propietario" : "Recepción"}</span>
        </div>
        <form action={signOut}><button className="text-sm font-bold underline">Salir</button></form>
      </header>

      <main className="mx-auto max-w-5xl p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Link href={`/panel?d=${prev.toISOString().slice(0, 10)}`} className="rounded-lg border bg-white px-3 py-2 font-bold" aria-label="Día anterior">←</Link>
          <h1 className="text-2xl font-extrabold capitalize">{dateIn(`${date}T12:00:00Z`, "UTC")}</h1>
          <Link href={`/panel?d=${next.toISOString().slice(0, 10)}`} className="rounded-lg border bg-white px-3 py-2 font-bold" aria-label="Día siguiente">→</Link>
          {date !== todayIn(tz) && <Link href="/panel" className="text-sm font-bold underline">Hoy</Link>}
          <span className="ml-auto text-sm text-[#6b7a72]">Por cobrar del día: <b className="text-[#0f2a1e]">{money(pendingCents)}</b></span>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {(courts ?? []).map((court) => {
            const list = visible.filter((b) => b.court_id === court.id);
            return (
              <section key={court.id} className="rounded-2xl border border-[#e3eae6] bg-white p-3">
                <h2 className="mb-2 font-extrabold">Cancha {court.label}</h2>
                {list.length === 0 && <p className="text-sm text-[#6b7a72]">Sin reservas.</p>}
                <div className="grid gap-2">
                  {list.map((b) => (
                    <BookingCard
                      key={b.id}
                      booking={{
                        ...b,
                        time: `${timeIn(b.starts_at, tz)}–${timeIn(b.ends_at, tz)}`,
                        statusLabel: STATUS_LABEL[b.status] ?? b.status,
                        holdExpiresAt: b.hold_expires_at,
                        deadline: b.deposit_due_at ? timeIn(b.deposit_due_at, tz) : null,
                      } as PanelBooking}
                      currentUserId={staff.userId}
                      undoSeconds={settings?.undo_seconds ?? 30}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}

// Una retención vencida ya no ocupa la cancha (aunque la base aún no la haya marcado).
function withoutExpiredHolds<T extends { status: string; hold_expires_at: string | null }>(list: T[]) {
  const now = Date.now();
  return list.filter((b) => b.status !== "hold" || (b.hold_expires_at !== null && new Date(b.hold_expires_at).getTime() > now));
}
