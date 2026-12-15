import { createClient } from "@/lib/supabase/server";
import { templateFor, DEFAULT_TEMPLATES, type TemplateKey } from "@/lib/whatsapp";
import { ConfigForms } from "./config-forms";

/** Configuración del club: todo lo que distingue a un club de otro es configuración (D-18). */
export async function Config({ clubId, isOwner }: { clubId: string; isOwner: boolean }) {
  const supabase = await createClient();
  const [{ data: club }, { data: s }, { data: venues }, { data: hours }, { data: rates }, { data: courts }] = await Promise.all([
    supabase.from("clubs").select("name, city, primary_color, whatsapp_phone").eq("id", clubId).single(),
    supabase.from("club_settings").select("*").eq("club_id", clubId).single(),
    supabase.from("venues").select("id, name").eq("club_id", clubId).eq("is_active", true).order("name"),
    supabase.from("opening_hours").select("weekday, opens_at, closes_at").eq("club_id", clubId),
    supabase.from("rates").select("id, name, weekdays, starts_at, ends_at, duration_minutes, price_cents").eq("club_id", clubId).order("starts_at").order("duration_minutes"),
    supabase.from("courts").select("id, label, is_active").eq("club_id", clubId).order("assign_order"),
  ]);
  if (!club || !s) return <p className="p-muted">No encontramos la configuración del club.</p>;

  const templates = Object.fromEntries(
    (Object.keys(DEFAULT_TEMPLATES) as TemplateKey[]).map((k) => [k, templateFor(k, s.whatsapp_templates)]),
  ) as Record<TemplateKey, string>;

  return (
    <ConfigForms
      readOnly={!isOwner}
      club={{ name: club.name, city: club.city ?? "", color: club.primary_color ?? "#0d6b48", whatsapp: (club.whatsapp_phone ?? "").replace(/^\+52/, "") }}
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
      }}
      venueId={venues?.[0]?.id ?? ""}
      hours={(hours ?? []).map((h) => ({ weekday: h.weekday, from: h.opens_at.slice(0, 5), to: h.closes_at.slice(0, 5) }))}
      rates={(rates ?? []).map((r) => ({ id: r.id, name: r.name, weekdays: r.weekdays, from: r.starts_at.slice(0, 5), to: r.ends_at.slice(0, 5), minutes: r.duration_minutes, price: r.price_cents / 100 }))}
      courts={courts ?? []}
      templates={templates}
    />
  );
}
