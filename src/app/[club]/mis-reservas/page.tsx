import type { Metadata } from "next";
import Link from "next/link";
import { siteShowsClub } from "@/lib/site-clubs";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import { getPlayer } from "@/lib/player-session";
import { nextDays } from "@/lib/format";
import { LoginForm, MyBookingsList, type MyBooking } from "./my-bookings";

export const metadata: Metadata = { title: "Mis reservas", robots: { index: false, follow: false } };

export default function MyBookingsPage({ params }: PageProps<"/[club]/mis-reservas">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-neutral-500">Cargando tus reservas…</p>}>
      <MyBookings params={params} />
    </Suspense>
  );
}

async function MyBookings({ params }: { params: PageProps<"/[club]/mis-reservas">["params"] }) {
  const { club: slug } = await params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug) || !siteShowsClub(slug)) notFound();
  const { data } = await createPublicClient().rpc("get_public_club", { p_slug: slug });
  const club = data?.[0];
  if (!club || club.plan === "directa") notFound();
  const player = await getPlayer(slug, club.club_id);
  const arena = club.plan === "arena";

  const bookings = player ? await loadBookings(club.club_id, player.phone) : [];

  return (
    <div className={`plan ${arena ? "pa" : "pc"} min-h-dvh`} style={{ "--brand": club.primary_color ?? "#1d3fb0", "--accent": club.accent_color ?? "#5cc8f2" } as React.CSSProperties}>
      <div className="mx-auto flex min-h-dvh max-w-[620px] flex-col">
        <header className="pl-hdr">
          <div className="pl-logo"><b>{club.name}</b></div>
          <Link href={`/${slug}`} className="pl-org">Reservar</Link>
        </header>
        <main className="pl-main one">
          <div>
            <h1 className="pl-h2">Mis reservas</h1>
            {player ? (
              <MyBookingsList slug={slug} venueId={club.venue_id} timeZone={club.timezone} bookings={bookings}
                days={nextDays(club.timezone, 14)} phone={player.phone} />
            ) : (
              <>
                <p className="pl-muted">Escribe el folio de cualquiera de tus reservas y el celular con el que reservaste. Desde aquí ves todas y puedes cambiar de horario.</p>
                <LoginForm slug={slug} />
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

async function loadBookings(clubId: string, phone: string): Promise<MyBooking[]> {
  const { data: rows } = await createServiceClient().rpc("player_bookings", { p_club_id: clubId, p_phone: phone });
  const now = Date.now();
  return (rows ?? []).map((b) => ({
    id: b.booking_id, folio: b.folio, startsAt: b.starts_at, endsAt: b.ends_at, court: b.court_label, status: b.status,
    payment: b.payment_status, priceCents: b.price_cents, paidCents: b.paid_cents, canChange: b.can_change, note: b.change_note, name: b.player_name,
    upcoming: new Date(b.ends_at).getTime() > now && ["reserved", "confirmed", "in_review"].includes(b.status),
  }));
}
