import { createClient } from "@/lib/supabase/server";
import { templateFor, DEFAULT_TEMPLATES, type TemplateKey } from "@/lib/whatsapp";
import { ConfigForms } from "./config-forms";

/** Configuración del club: todo lo que distingue a un club de otro es configuración (D-18). */
export async function Config({ clubId, isOwner, plan, account }: { clubId: string; isOwner: boolean; plan: "directa" | "club" | "arena"; account?: React.ReactNode }) {
  const supabase = await createClient();
  const [{ data: club }, { data: s }, { data: venues }, { data: hours }, { data: rates }, { data: courts }] = await Promise.all([
    supabase.from("clubs").select("name, city, primary_color, accent_color, tagline, whatsapp_phone, legal_name, privacy_email").eq("id", clubId).single(),
    supabase.from("club_settings").select("*").eq("club_id", clubId).single(),
    supabase.from("venues").select("id, name").eq("club_id", clubId).eq("is_active", true).order("name"),
    supabase.from("opening_hours").select("weekday, opens_at, closes_at").eq("club_id", clubId),
    supabase.from("rates").select("id, name, weekdays, starts_at, ends_at, duration_minutes, price_cents").eq("club_id", clubId).order("starts_at").order("duration_minutes"),
    supabase.from("courts").select("id, label, is_active, description").eq("club_id", clubId).order("assign_order"),
  ]);
  const extra = plan !== "directa";
  const [{ data: items }, { data: classes }, { data: tournaments }, { data: cats }] = extra
    ? await Promise.all([
        supabase.from("equipment_items").select("id, name, price_cents, stock, is_active").eq("club_id", clubId).order("created_at"),
        supabase.from("classes").select("id, title, coach, weekday, starts_at, duration_minutes, capacity, price_cents, is_active").eq("club_id", clubId).order("weekday").order("starts_at"),
        supabase.from("tournaments").select("id, name, starts_on, registration_open").eq("club_id", clubId).order("starts_on"),
        supabase.from("tournament_categories").select("tournament_id, name, capacity").eq("club_id", clubId),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  if (!club || !s) return <p className="p-muted">No encontramos la configuración del club.</p>;

  const templates = Object.fromEntries(
    (Object.keys(DEFAULT_TEMPLATES) as TemplateKey[]).map((k) => [k, templateFor(k, s.whatsapp_templates)]),
  ) as Record<TemplateKey, string>;

  return (
    <ConfigForms
      account={account}
      readOnly={!isOwner}
      club={{ name: club.name, city: club.city ?? "", color: club.primary_color ?? "#0d6b48", accent: club.accent_color ?? club.primary_color ?? "#5cc8f2", tagline: club.tagline ?? "", whatsapp: (club.whatsapp_phone ?? "").replace(/^\+52/, ""), legalName: club.legal_name ?? "", privacyEmail: club.privacy_email ?? "" }}
      plan={plan}
      equipment={(items ?? []).map((i) => ({ id: i.id, name: i.name, price: i.price_cents / 100, stock: i.stock, active: i.is_active }))}
      classes={(classes ?? []).map((k) => ({ id: k.id, title: k.title, coach: k.coach, weekday: k.weekday, at: k.starts_at.slice(0, 5), minutes: k.duration_minutes, capacity: k.capacity, price: k.price_cents / 100, active: k.is_active }))}
      tournaments={(tournaments ?? []).map((t) => ({ id: t.id, name: t.name, date: t.starts_on, open: t.registration_open, categories: (cats ?? []).filter((c) => c.tournament_id === t.id).map((c) => `${c.name} (${c.capacity})`).join(", ") }))}
      rules={{
        durations: s.allowed_durations_minutes,
        holdWeb: s.hold_minutes_web,
        holdReception: s.hold_minutes_reception,
        deadline: s.deposit_deadline_hours,
        mode: s.deposit_mode,
        fixed: (s.deposit_fixed_cents ?? 15000) / 100,
        percent: s.deposit_percent ?? 30,
        transfer: s.transfer_instructions ?? "",
        policy: s.cancellation_policy ?? "",
        bankName: s.bank_name ?? "", bankHolder: s.bank_holder ?? "", clabe: s.bank_clabe ?? "",
      }}
      venueId={venues?.[0]?.id ?? ""}
      hours={(hours ?? []).map((h) => ({ weekday: h.weekday, from: h.opens_at.slice(0, 5), to: h.closes_at.slice(0, 5) }))}
      rates={(rates ?? []).map((r) => ({ id: r.id, name: r.name, weekdays: r.weekdays, from: r.starts_at.slice(0, 5), to: r.ends_at.slice(0, 5), minutes: r.duration_minutes, price: r.price_cents / 100 }))}
      courts={courts ?? []}
      templates={templates}
    />
  );
}
