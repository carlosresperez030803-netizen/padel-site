import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { siteShowsClub } from "@/lib/site-clubs";
import { Suspense } from "react";
import { io } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { nextDays } from "@/lib/format";
import { BookingFlow } from "./booking-flow";
import { PlanFlow, type PlanBracket } from "./plan-flow";
import { toIdentity } from "@/components/club-identity";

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
  if (!/^[a-z0-9-]{1,60}$/.test(slug) || !siteShowsClub(slug)) notFound();

  const supabase = createPublicClient();
  const { data } = await supabase.rpc("get_public_club", { p_slug: slug });
  const club = data?.[0];
  if (!club) notFound();
  await io(); // Los días disponibles dependen de la fecha actual.
  const days = nextDays(club.timezone, 7);
  const { data: idRow } = await supabase.from("club_identity")
    .select("style, hero_image_url, hero_title, hero_lead, hero_note, instagram, gallery").eq("club_id", club.club_id).maybeSingle();
  const identity = toIdentity(idRow);

  // La experiencia depende del plan del club (D-18): mismo sistema, otra manera de elegir.
  if (club.plan === "directa") {
    return (
      <BookingFlow
        club={{
          slug,
          name: club.name,
          color: club.primary_color ?? "#0d6b48",
          accent: club.accent_color ?? "#5cc8f2",
          timeZone: club.timezone,
          city: club.city,
          tagline: club.tagline,
          venueId: club.venue_id,
          durations: club.allowed_durations_minutes,
          cancellationPolicy: club.cancellation_policy,
        }}
        days={days}
        identity={identity}
      />
    );
  }

  const [{ data: courts }, { data: classes }, { data: sessions }, tournamentsRes, boardRes, { data: hours }, { data: promos }, { data: hasCodes }, bracketsRes, { data: kitchen }, { data: menu }] = await Promise.all([
    supabase.from("courts").select("id, label, is_covered, description, assign_order").eq("venue_id", club.venue_id).eq("is_active", true).order("assign_order").order("label"),
    supabase.from("classes").select("id, title, coach, level, duration_minutes, price_cents, court_id, weekday, starts_at").eq("club_id", club.club_id).eq("is_active", true).order("weekday").order("starts_at"),
    supabase.rpc("class_sessions", { p_club_id: club.club_id, p_days: 14 }),
    club.plan === "arena"
      ? supabase.from("tournaments").select("id, name, starts_on, description, entry_cents").eq("club_id", club.club_id).eq("registration_open", true).order("starts_on")
      : Promise.resolve({ data: [] as { id: string; name: string; starts_on: string; description: string | null; entry_cents: number }[] }),
    club.plan === "arena" ? supabase.rpc("tournament_board", { p_club_id: club.club_id }) : Promise.resolve({ data: [] as { tournament_id: string; category_id: string; category: string; capacity: number; taken: number }[] }),
    supabase.from("opening_hours").select("weekday, opens_at, closes_at").eq("venue_id", club.venue_id),
    supabase.rpc("public_promotions", { p_club_id: club.club_id }),
    supabase.rpc("club_has_promo_codes", { p_club_id: club.club_id }),
    club.plan === "arena" ? supabase.rpc("club_brackets", { p_club_id: club.club_id }) : Promise.resolve({ data: [] }),
    club.plan !== "arena" ? Promise.resolve({ data: null }) : supabase.from("club_kitchens").select("name, tagline, hours, note, accent_color, photo_url, opens_at, closes_at").eq("club_id", club.club_id).eq("is_active", true).maybeSingle(),
    club.plan !== "arena" ? Promise.resolve({ data: [] }) : supabase.from("menu_items").select("id, section, name, description, price_cents").eq("club_id", club.club_id).eq("is_active", true).order("sort").order("name"),
  ]);
  const courtLabel = new Map((courts ?? []).map((c) => [c.id, c.label]));
  const board = boardRes.data ?? [];
  // Un cuadro por categoría; la hora mostrada es la del último resultado capturado.
  const brackets = new Map<string, PlanBracket>();
  for (const m of (bracketsRes.data ?? []) as { tournament: string; category_id: string; category: string; round: number; slot: number; pair1: string | null; pair2: string | null; is_bye: boolean; winner: number | null; score: string | null; updated_at: string }[]) {
    const b = brackets.get(m.category_id) ?? { key: m.category_id, tournament: m.tournament, category: m.category, updatedAt: m.updated_at, matches: [] };
    if (m.updated_at > b.updatedAt) b.updatedAt = m.updated_at;
    b.matches.push({ id: `${m.category_id}-${m.round}-${m.slot}`, round: m.round, slot: m.slot, pair1: m.pair1, pair2: m.pair2, isBye: m.is_bye, winner: m.winner === 1 ? 1 : m.winner === 2 ? 2 : null, score: m.score });
    brackets.set(m.category_id, b);
  }

  return (
    <PlanFlow
      variant={club.plan}
      club={{
        slug,
        name: club.name,
        color: club.primary_color ?? "#1d3fb0",
        accent: club.accent_color ?? "#5cc8f2",
        tagline: club.tagline,
        timeZone: club.timezone,
        city: club.city,
        venueId: club.venue_id,
        durations: club.allowed_durations_minutes,
        cancellationPolicy: club.cancellation_policy,
        deposit: { mode: club.deposit_mode, fixedCents: club.deposit_fixed_cents, percent: club.deposit_percent },
        promoCodes: hasCodes === true,
      }}
      days={days}
      brackets={[...brackets.values()]}
      identity={identity}
      kitchen={kitchen && menu?.length ? {
        name: kitchen.name, tagline: kitchen.tagline, hours: kitchen.hours, note: kitchen.note, accent: kitchen.accent_color, photo: kitchen.photo_url, opens: kitchen.opens_at, closes: kitchen.closes_at,
        items: menu.map((m) => ({ id: m.id, section: m.section, name: m.name, description: m.description, priceCents: m.price_cents })),
      } : null}
      promos={(promos ?? []).map((p) => ({
        name: p.name, percentOff: p.percent_off, amountOffCents: p.amount_off_cents, weekdays: p.weekdays,
        starts: p.starts_time.slice(0, 5), ends: p.ends_time.slice(0, 5), validUntil: p.valid_until,
      }))}
      hours={(hours ?? []).map((h) => ({ weekday: h.weekday, opens: h.opens_at.slice(0, 5), closes: h.closes_at.slice(0, 5) }))}
      courts={(courts ?? []).map((c) => ({ id: c.id, label: c.label, covered: c.is_covered, description: c.description }))}
      classes={(classes ?? []).map((k) => ({
        id: k.id, title: k.title, coach: k.coach, level: k.level, minutes: k.duration_minutes, priceCents: k.price_cents,
        courtLabel: k.court_id ? courtLabel.get(k.court_id) ?? null : null,
      }))}
      sessions={(sessions ?? []).map((s) => ({ classId: s.class_id, date: s.session_date, startsAt: s.starts_at, spotsLeft: s.spots_left }))}
      tournaments={(tournamentsRes.data ?? []).map((t) => ({
        id: t.id, name: t.name, startsOn: t.starts_on, description: t.description, entryCents: t.entry_cents,
        categories: board.filter((b) => b.tournament_id === t.id).map((b) => ({ id: b.category_id, name: b.category, capacity: b.capacity, taken: b.taken })),
      }))}
    />
  );
}
