import { createClient } from "@/lib/supabase/server";
import { Bracket } from "@/components/bracket";
import { AddPair, GenerateBracket, MatchEditor, RemovePair } from "./bracket-forms";
import { capitalizeFirst, money, timeIn } from "@/lib/format";
import { CancelEnrollmentButton, PaidToggle } from "./activity-buttons";
import { AddStudent, CapacityPicker, ClassActions, DeleteTournament, NewClass, NotifyList, type Contact } from "./class-forms";
import { fillTemplate, templateFor, waLink, type TemplateKey } from "@/lib/whatsapp";

type Club = { id: string; name: string; timezone: string };
async function draftMaker(supabase: Awaited<ReturnType<typeof createClient>>, club: Club) {
  const { data } = await supabase.from("club_settings").select("whatsapp_templates").eq("club_id", club.id).maybeSingle();
  return (key: TemplateKey, phone: string | null, values: Record<string, string>) =>
    phone ? waLink(phone, fillTemplate(templateFor(key, data?.whatsapp_templates), { club: club.name, ...values })) : null;
}
const first = (name: string) => name.split(" ")[0];

const WEEKDAY = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

/** Clases (Club y Arena): próximas sesiones con sus inscritos. */
export async function ClassesPanel({ club, isOwner }: { club: Club; isOwner: boolean }) {
  const clubId = club.id;
  const timeZone = club.timezone;
  const supabase = await createClient();
  const draft = await draftMaker(supabase, club);
  const [{ data: classes }, { data: sessions }, { data: enrolled }, { data: courts }] = await Promise.all([
    supabase.from("classes").select("id, title, coach, level, weekday, starts_at, duration_minutes, capacity, price_cents, court_id, is_active").eq("club_id", clubId).order("weekday").order("starts_at"),
    supabase.rpc("class_sessions", { p_club_id: clubId, p_days: 14 }),
    supabase.from("class_enrollments").select("id, class_id, session_date, player_name, player_phone, code, created_at").eq("club_id", clubId).eq("status", "enrolled").order("created_at"),
    supabase.from("courts").select("id, label").eq("club_id", clubId),
  ]);
  const label = new Map((courts ?? []).map((c) => [c.id, c.label]));
  const day = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short", day: "numeric", month: "short" });
  const longDay = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "long", day: "numeric", month: "long" });
  const courtList = (courts ?? []).map((c) => ({ id: c.id, label: c.label }));
  if (!classes?.length) {
    return (
      <div className="grid gap-3">
        {isOwner && <NewClass courts={courtList} />}
        <p className="p-muted">Todavía no hay clases.{isOwner ? " Crea la primera con «Nueva clase»." : " El propietario las da de alta aquí."}</p>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
    {isOwner && <NewClass courts={courtList} />}
    <div className="grid gap-3 lg:grid-cols-2">
      {classes.map((k) => {
        const ss = (sessions ?? []).filter((s) => s.class_id === k.id).slice(0, 2);
        const values = (startsAt: string) => ({ clase: k.title, profesor: k.coach, fecha: longDay.format(new Date(startsAt)).replace(",", ""), hora: timeIn(startsAt, timeZone) });
        const upcoming: Contact[] = (sessions ?? []).filter((s) => s.class_id === k.id).flatMap((s) =>
          (enrolled ?? []).filter((e) => e.class_id === k.id && e.session_date === s.session_date)
            .map((e) => ({ name: `${e.player_name} · ${day.format(new Date(s.starts_at))}`, href: draft("clase_cancelada", e.player_phone, { nombre: first(e.player_name), ...values(s.starts_at) }) })));
        const nextTaken = ss[0] ? (enrolled ?? []).filter((e) => e.class_id === k.id && e.session_date === ss[0].session_date).length : 0;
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
            {isOwner && (
              <div className="p-act-tools">
                <CapacityPicker id={k.id} capacity={k.capacity} taken={nextTaken} />
                <ClassActions id={k.id} title={k.title} active={k.is_active} upcoming={upcoming} />
              </div>
            )}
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
                          <span className="p-pair-act">
                            <a className="mp grid place-items-center" target="_blank" rel="noopener noreferrer"
                              href={draft("clase_recordatorio", e.player_phone, { nombre: first(e.player_name), ...values(s.starts_at) }) ?? undefined}>Recordar</a>
                            <CancelEnrollmentButton id={e.id} name={e.player_name} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {k.is_active && <AddStudent classId={k.id} date={s.session_date} full={list.length >= k.capacity} />}
                  {list.length > 0 && (
                    <details className="p-sess-more">
                      <summary>No habrá clase esta fecha: avisar a los {list.length}</summary>
                      <NotifyList label="Avisar" people={list.map((e) => ({ name: e.player_name, href: draft("clase_cancelada", e.player_phone, { nombre: first(e.player_name), ...values(s.starts_at) }) }))} />
                      <small className="p-muted">Después libera sus lugares con «Liberar lugar».</small>
                    </details>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
    </div>
  );
}

/** Torneos (Arena): parejas inscritas por categoría y su pago. */
export async function TournamentsPanel({ club, isOwner }: { club: Club; isOwner: boolean }) {
  const clubId = club.id;
  const supabase = await createClient();
  const draft = await draftMaker(supabase, club);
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
              <span className="flex flex-wrap items-center justify-end gap-2">
                <em>{paid} de {all.length} pagadas</em>
                {isOwner && <DeleteTournament id={t.id} name={t.name} pairs={all.map((e) => ({
                  name: `${e.player1} y ${e.player2}`,
                  href: draft("torneo_cancelado", e.contact_phone, {
                    nombre: first(e.player1), torneo: t.name, fecha: fmt.format(new Date(`${t.starts_on}T12:00:00Z`)),
                    pago: e.paid ? "Como ya pagaron la inscripción, les decimos cómo se las devolvemos. " : "",
                  }),
                }))} />}
              </span>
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
