import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { io } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { nextDays } from "@/lib/format";
import { BookingFlow } from "./booking-flow";

export const metadata: Metadata = { title: "Reserva tu cancha" };

export default function ClubPage({ params }: PageProps<"/[club]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-neutral-500">Cargando horarios…</p>}>
      <ClubBooking params={params} />
    </Suspense>
  );
}

async function ClubBooking({ params }: { params: PageProps<"/[club]">["params"] }) {
  const { club: slug } = await params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) notFound();

  const { data } = await createPublicClient().rpc("get_public_club", { p_slug: slug });
  const club = data?.[0];
  if (!club) notFound();
  await io(); // Los días disponibles dependen de la fecha actual.

  // Directa con una sede. Varias sedes llegan con Club y Arena.
  return (
    <BookingFlow
      club={{
        name: club.name,
        color: club.primary_color ?? "#0d6b48",
        timeZone: club.timezone,
        venueId: club.venue_id,
        venueName: club.venue_name,
        durations: club.allowed_durations_minutes,
        depositMode: club.deposit_mode,
        depositFixedCents: club.deposit_fixed_cents,
        depositPercent: club.deposit_percent,
        cancellationPolicy: club.cancellation_policy,
      }}
      days={nextDays(club.timezone, 7)}
    />
  );
}
