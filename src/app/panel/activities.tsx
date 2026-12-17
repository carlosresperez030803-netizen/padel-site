import { createClient } from "@/lib/supabase/server";
import { Bracket } from "@/components/bracket";
import { AddPair, GenerateBracket, MatchEditor, RemovePair } from "./bracket-forms";
import { capitalizeFirst, money, timeIn } from "@/lib/format";
import { CancelEnrollmentButton, PaidToggle } from "./activity-buttons";

const WEEKDAY = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

/** Clases (Club y Arena): próximas sesiones con sus inscritos. */
export async function ClassesPanel({ clubId, timeZone }: { clubId: string; timeZone: string }) {
  const supabase = await createClient();
  const [{ data: classes }, { data: sessions }, { data: enrolled }, { data: courts }] = await Promise.all([
    supabase.from("classes").select("id, title, coach, level, weekday, starts_at, duration_minutes, capacity, price_cents, court_id, is_active").eq("club_id", clubId).order("weekday").order("starts_at"),
    supabase.rpc("class_sessions", { p_club_id: clubId, p_days: 14 }),
    supabase.from("class_enrollments").select("id, class_id, session_date, player_name, player_phone, code, created_at").eq("club_id", clubId).eq("status", "enrolled").order("created_at"),
    supabase.from("courts").select("id, label").eq("club_id", clubId),
  ]);
  const label = new Map((courts ?? []).map((c) => [c.id, c.label]));
  const day = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short", day: "numeric", month: "short" });
  if (!classes?.length) return <p className="p-muted">Todavía no hay clases. El propietario las da de alta en Configuración.</p>;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {classes.map((k) => {
        const ss = (sessions ?? []).filter((s) => s.class_id === k.id).slice(0, 2);
        return (
          <section key={k.id} className={`p-act ${k.is_active ? "" : "off"}`}>
            <header>
              <div>
                <b>{k.title}</b>
                <small>{WEEKDAY[k.weekday]} {k.starts_at.slice(0, 5)} · {k.duration_minutes} min · con {k.coach}{k.court_id ? ` · cancha ${label.get(k.court_id)}` : ""}</small>
              </div>
              <em>{money(k.price_cents)}</em>
            </header>
            {!k.is_active && <p className="p-muted text-sm">Pausada: no aparece en la página del club.</p>}
            {ss.map((s) => {
              const list = (enrolled ?? []).filter((e) => e.class_id === k.id && e.session_date === s.session_date);
              return (
                <div key={s.session_date} className="p-act-s">
                  <p><b>{capitalizeFirst(day.format(new Date(s.starts_at)).replace(",", ""))} · {timeIn(s.starts_at, timeZone)}</b><span>{list.length} de {k.capacity} lugares</span></p>
                  {list.length === 0 ? <small className="p-muted">Sin inscritos todavía.</small> : (
                    <ul>
                      {list.map((e) => (
                        <li key={e.id}>
                          <span>{e.player_name}<small>{e.player_phone.replace(/^\+52/, "")} · {e.code}</small></span>
                          <CancelEnrollmentButton id={e.id} name={e.player_name} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

/** Torneos (Arena): parejas inscritas por categoría y su pago. */
export async function TournamentsPanel({ clubId }: { clubId: string }) {
  const supabase = await createClient();
  const [{ data: tournaments }, { data: cats }, { data: entries }, { data: matches }] = await Promise.all([
    supabase.from("tournaments").select("id, name, starts_on, entry_cents, registration_open").eq("club_id", clubId).order("starts_on"),
    supabase.from("tournament_categories").select("id, tournament_id, name, capacity").eq("club_id", clubId).order("name"),
    supabase.from("tournament_entries").select("id, category_id, player1, player2, contact_phone, code, paid, created_at").eq("club_id", clubId).order("created_at"),
    supabase.from("tournament_matches").select("id, category_id, round, slot, entry1_id, entry2_id, is_bye, winner_id, score").eq("club_id", clubId),
  ]);
  const pairName = new Map((entries ?? []).map((e) => [e.id, `${e.player1} / ${e.player2}`]));
  if (!tournaments?.length) return <p className="p-muted">Todavía no hay torneos. El propietario los da de alta en Configuración.</p>;
  const fmt = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="grid gap-4">
      {tournaments.map((t) => {
        const tc = (cats ?? []).filter((c) => c.tournament_id === t.id);
        const all = (entries ?? []).filter((e) => tc.some((c) => c.id === e.category_id));
        const paid = all.filter((e) => e.paid).length;
        return (
          <section key={t.id} className="p-act">
            <header>
              <div><b>{t.name}</b><small className="first-letter:uppercase">{fmt.format(new Date(`${t.starts_on}T12:00:00Z`))} · {money(t.entry_cents)} por pareja</small></div>
              <em>{paid} de {all.length} pagadas</em>
            </header>
            <div className="grid gap-3 lg:grid-cols-3">
              {tc.map((c) => {
                const list = all.filter((e) => e.category_id === c.id);
                const cm = (matches ?? []).filter((m) => m.category_id === c.id);
                const locked = cm.some((m) => m.winner_id && !m.is_bye);
                return (
                  <div key={c.id} className="p-act-s">
                    <p><b>{c.name}</b><span>{list.length} de {c.capacity}</span></p>
                    <i className="p-act-bar"><em style={{ width: `${Math.round((list.length / c.capacity) * 100)}%` }} /></i>
                    {list.length === 0 ? <small className="p-muted">Sin parejas todavía.</small> : (
                      <ul>
                        {list.map((e) => (
                          <li key={e.id}>
                            <span>{e.player1} y {e.player2}<small>{e.contact_phone.replace(/^\+52/, "")} · {e.code}</small></span>
                            <span className="p-pair-act">
                              <PaidToggle id={e.id} paid={e.paid} />
                              {!locked && <RemovePair entryId={e.id} name={`${e.player1} y ${e.player2}`} hasBracket={cm.length > 0} />}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <AddPair categoryId={c.id} full={list.length >= c.capacity} locked={locked} />
                    {locked && <small className="p-muted">El cuadro ya tiene resultados: las parejas quedan fijas.</small>}
                  </div>
                );
              })}
            </div>
            {tc.map((c) => {
              const ms = (matches ?? []).filter((m) => m.category_id === c.id);
              const pairs = all.filter((e) => e.category_id === c.id).length;
              const started = ms.some((m) => m.winner_id && !m.is_bye);
              const name = (id: string | null) => (id ? pairName.get(id) ?? null : null);
              return (
                <div key={c.id} className="p-bk">
                  <header>
                    <b>Cuadro · {c.name}</b>
                    {!started && <GenerateBracket categoryId={c.id} again={ms.length > 0} pairs={pairs} />}
                  </header>
                  {ms.length === 0 ? <small className="p-muted">{pairs < 2 ? "Se arma cuando haya al menos 2 parejas." : "Cuando cierren las inscripciones, arma el cuadro: el orden se sortea y las parejas sobrantes descansan en la primera ronda."}</small> : (
                    <Bracket
                      matches={ms.map((m) => ({
                        id: m.id, round: m.round, slot: m.slot, pair1: name(m.entry1_id), pair2: name(m.entry2_id), isBye: m.is_bye,
                        winner: m.winner_id ? (m.winner_id === m.entry1_id ? 1 : 2) : null, score: m.score,
                      }))}
                      editor={(b) => {
                        const m = ms.find((x) => x.id === b.id)!;
                        return <MatchEditor matchId={m.id} e1={m.entry1_id} e2={m.entry2_id} n1={b.pair1} n2={b.pair2} winner={m.winner_id} score={m.score} />;
                      }}
                    />
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
