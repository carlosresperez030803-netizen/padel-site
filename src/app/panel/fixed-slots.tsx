import { createClient } from "@/lib/supabase/server";
import { capitalizeFirst, money, todayIn } from "@/lib/format";
import { FixedRequest, FixedSlotForm, FixedStatusButtons } from "./fixed-forms";

// Turnos fijos: recepción los captura en todos los planes (P14). En Club y Arena también llegan
// solicitudes en línea que recepción aprueba o rechaza (P49).

const WEEKDAY = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export async function FixedSlotsPanel({ clubId, timeZone, clubName }: { clubId: string; timeZone: string; clubName: string }) {
  const supabase = await createClient();
  const nowIso = new Date().toISOString();
  const [{ data: slots }, { data: courts }, { data: settings }, { data: upcoming }] = await Promise.all([
    supabase.from("fixed_slots").select("id, court_id, weekday, starts_at, duration_minutes, player_name, player_phone, note, status, source, code, starts_on, ends_on, created_at")
      .eq("club_id", clubId).in("status", ["requested", "active", "paused"]).order("weekday").order("starts_at"),
    supabase.from("courts").select("id, label").eq("club_id", clubId).eq("is_active", true).order("assign_order"),
    supabase.from("club_settings").select("allowed_durations_minutes").eq("club_id", clubId).single(),
    supabase.from("bookings").select("fixed_slot_id, starts_at, status, price_cents").eq("club_id", clubId)
      .not("fixed_slot_id", "is", null).gte("starts_at", nowIso).in("status", ["reserved", "confirmed"]).order("starts_at"),
  ]);
  const label = new Map((courts ?? []).map((c) => [c.id, c.label]));
  const today = todayIn(timeZone);
  const day = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short", day: "numeric", month: "short" });
  const requests = (slots ?? []).filter((s) => s.status === "requested");
  const running = (slots ?? []).filter((s) => s.status !== "requested");

  // Fechas esperadas en las próximas 8 semanas menos las que sí tienen reserva = fechas con choque.
  const expected = (s: { weekday: number; starts_on: string; ends_on: string | null }) => {
    let n = 0;
    for (let i = 1; i <= 55; i++) {
      const d = new Date(`${today}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      const iso = d.toISOString().slice(0, 10);
      if (d.getUTCDay() === s.weekday && iso >= s.starts_on && (!s.ends_on || iso <= s.ends_on)) n++;
    }
    return n;
  };

  return (
    <div className="grid gap-5">
      {requests.length > 0 && (
        <section className="p-act p-fx-req">
          <header><div><b>Solicitudes en línea</b><small>No ocupan cancha hasta que las apruebes. Al aprobar se revisan los choques fecha por fecha.</small></div></header>
          {requests.map((s) => {
            const when = `${WEEKDAY[s.weekday].toLowerCase()} a las ${s.starts_at.slice(0, 5)}`;
            return (
              <FixedRequest key={s.id} id={s.id} courts={(courts ?? []).map((c) => ({ id: c.id, label: c.label }))}
                title={`${s.player_name} · ${WEEKDAY[s.weekday]} ${s.starts_at.slice(0, 5)} · ${s.duration_minutes} min`}
                detail={`${s.player_phone.replace(/^\+52/, "")} · código ${s.code}${s.note ? ` · «${s.note}»` : ""}`}
                wa={{ phone: s.player_phone, first: s.player_name.split(" ")[0], when, club: clubName }}
              />
            );
          })}
        </section>
      )}

      <section className="p-act">
        <header><div><b>Nuevo turno fijo</b><small>Se aparta la misma cancha cada semana. Se crean las fechas de las próximas 8 semanas y se siguen creando solas.</small></div></header>
        <FixedSlotForm courts={(courts ?? []).map((c) => ({ id: c.id, label: c.label }))} durations={settings?.allowed_durations_minutes ?? [60, 90]} today={today} />
      </section>

      {running.length === 0 ? <p className="p-muted">Todavía no hay turnos fijos.</p> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {ORDER.filter((w) => running.some((s) => s.weekday === w)).map((w) => (
            <section key={w} className="p-act">
              <header><div><b>{WEEKDAY[w]}</b><small>{running.filter((s) => s.weekday === w).length} turno(s)</small></div></header>
              {running.filter((s) => s.weekday === w).map((s) => {
                const next = (upcoming ?? []).filter((b) => b.fixed_slot_id === s.id);
                const missing = s.status === "active" ? Math.max(0, expected(s) - next.length) : 0;
                return (
                  <div key={s.id} className={`p-act-s ${s.status === "paused" ? "p-fx-paused" : ""}`}>
                    <p><b>{s.starts_at.slice(0, 5)} · cancha {s.court_id ? label.get(s.court_id) : "—"} · {s.duration_minutes} min</b><span>{s.status === "paused" ? "Pausado" : next[0] ? money(next[0].price_cents) : ""}</span></p>
                    <small className="p-fx-who">{s.player_name} · {s.player_phone.replace(/^\+52/, "")}{s.source === "web" ? " · pedido en línea" : ""}{s.note ? ` · ${s.note}` : ""}</small>
                    {s.status === "active" && (
                      <small className="p-muted">
                        {next[0] ? `Próxima: ${capitalizeFirst(day.format(new Date(next[0].starts_at)).replace(",", ""))}` : "Sin fechas próximas"}
                        {missing > 0 && <span className="p-fx-warn"> · {missing} fecha(s) sin cancha por choque o cierre</span>}
                      </small>
                    )}
                    <FixedStatusButtons id={s.id} status={s.status as "active" | "paused"} name={s.player_name} />
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
