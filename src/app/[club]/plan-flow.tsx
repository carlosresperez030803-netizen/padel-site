"use client";
/* eslint-disable @next/next/no-img-element -- fotos del club por URL; no dependen de optimización */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { money, timeIn } from "@/lib/format";
import {
  enrollInClass,
  getCourtSlots,
  getHoldEquipment,
  holdChosenCourt,
  registerPair,
  requestFixedSlot,
  applyPromoCode,
  releaseHold,
  retryHold,
  submitBookingWithEquipment,
  type CourtSlot,
  type EquipmentOffer,
  type Hold,
} from "./actions";
import { Bracket, type BracketMatch } from "@/components/bracket";
import { useRoving } from "@/lib/use-roving";
import { ArenaMap } from "./arena-map";
import { BookingSentence, IdentityClosing, IdentityHero, type ClubIdentity } from "@/components/club-identity";

// Club («¿Qué quieres reservar?») y Arena («¿En qué cancha quieres jugar?») comparten la misma
// agenda, retención y folio que Directa. Cambia cómo se elige: por cancha o sobre el mapa.

export type PlanClub = {
  slug: string;
  name: string;
  color: string;
  accent: string;
  tagline: string | null;
  timeZone: string;
  city: string | null;
  venueId: string;
  durations: number[];
  cancellationPolicy: string | null;
  deposit: { mode: "fixed" | "percent" | "none"; fixedCents: number | null; percent: number | null };
  promoCodes?: boolean;
};
export type PlanCourt = { id: string; label: string; covered: boolean; description: string | null };
export type PlanClass = { id: string; title: string; coach: string; level: string | null; minutes: number; priceCents: number; courtLabel: string | null };
export type PlanSession = { classId: string; date: string; startsAt: string; spotsLeft: number };
export type PlanTournament = {
  id: string; name: string; startsOn: string; description: string | null; entryCents: number;
  categories: { id: string; name: string; capacity: number; taken: number }[];
};
export type PlanBracket = { key: string; tournament: string; category: string; updatedAt: string; matches: BracketMatch[] };
export type PlanPromo = { name: string; percentOff: number | null; amountOffCents: number | null; weekdays: number[]; starts: string; ends: string; validUntil: string | null };
export type PlanHours = { weekday: number; opens: string; closes: string };
export type PlanKitchen = {
  name: string; tagline: string | null; hours: string | null; note: string | null; accent: string | null;
  photo: string | null; opens: string | null; closes: string | null;
  items: { id: string; section: string; name: string; description: string | null; priceCents: number | null }[];
};
type Day = { date: string; weekday: string; day: number; month: string; long: string };

function depositFor(d: PlanClub["deposit"], price: number) {
  if (d.mode === "fixed") return Math.min(d.fixedCents ?? 0, price);
  if (d.mode === "percent") return Math.min(price, Math.ceil((price * (d.percent ?? 0)) / 100 / 100) * 100);
  return 0;
}
const endTime = (startsAt: string, minutes: number, tz: string) =>
  timeIn(new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString(), tz);
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function PlanFlow(props: {
  variant: "club" | "arena";
  club: PlanClub;
  days: Day[];
  courts: PlanCourt[];
  classes: PlanClass[];
  sessions: PlanSession[];
  tournaments: PlanTournament[];
  hours: PlanHours[];
  promos: PlanPromo[];
  brackets: PlanBracket[];
  kitchen?: PlanKitchen | null;
  identity?: ClubIdentity | null;
}) {
  const { variant, club, courts } = props;
  const arena = variant === "arena";
  const tabs: [string, string][] = [["canchas", "Canchas"]];
  // La cocina va justo después de canchas: es parte de la experiencia del club.
  if (props.kitchen) tabs.push(["cocina", props.kitchen.name]);
  tabs.push(["clases", "Clases"]);
  if (arena && (props.tournaments.length || props.brackets.length)) tabs.push(["torneo", "Torneo"]);
  tabs.push(["fijo", "Turno fijo"]);
  const [tab, setTab] = useState("canchas");
  const tabsRef = useRoving<HTMLDivElement>({ activate: true });

  return (
    <div className={`plan ${arena ? "pa" : "pc"} min-h-dvh`} data-style={props.identity?.style} style={{ "--brand": club.color, "--accent": club.accent } as React.CSSProperties}>
      <div className="mx-auto flex min-h-dvh max-w-[520px] flex-col md:max-w-[1100px]">
        <a href="#pl-panel" className="skip">Saltar a reservar</a>
        {props.identity ? (
          <IdentityHero identity={props.identity} slug={club.slug} name={club.name} city={club.city} tagline={club.tagline} />
        ) : (<>
        <header className="pl-hdr">
          <div className="pl-logo">
            <Mark />
            <b>{club.name}</b>
          </div>
          <nav className="pl-nav">
            <Link href={`/${club.slug}/mis-reservas`} className="pl-org" prefetch={false}>Mis reservas</Link>
            <Link href={`/panel?club=${club.slug}`} className="pl-org pl-org-quiet" prefetch={false}>Soy organizador</Link>
          </nav>
        </header>
        {!arena && (
          <section className="pl-hero">
            <p>{club.city ?? "Club de pádel"}</p>
            <h1>{club.tagline ?? "Reserva tu cancha"}</h1>
            <span>{courts.length} canchas{courts.every((c) => c.covered) ? " techadas" : ""} · reserva, renta equipo y toma clases</span>
          </section>
        )}
        </>)}
        {props.kitchen && <KitchenTeaser kitchen={props.kitchen} tz={club.timeZone} onOpen={() => { setTab("cocina"); document.getElementById("pl-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} />}
        <span id="reservar" />
        <PromoBanner promos={props.promos} />
        <div className="pl-tabs" id="pl-tabs" role="tablist" aria-label="Qué quieres hacer" ref={tabsRef}>
          {tabs.map(([k, n]) => (
            <button key={k} id={`tab-${k}`} role="tab" type="button" aria-selected={tab === k} aria-controls="pl-panel" onClick={() => setTab(k)}>{n}</button>
          ))}
        </div>
        <div id="pl-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "canchas" && <CourtBooking {...props} />}
        {tab === "clases" && <Classes club={club} classes={props.classes} sessions={props.sessions} />}
        {tab === "torneo" && <Tournaments tournaments={props.tournaments} brackets={props.brackets} tz={club.timeZone} />}
        {tab === "fijo" && <FixedRequest club={club} hours={props.hours} />}
        {tab === "cocina" && props.kitchen && <KitchenMenu kitchen={props.kitchen} />}
        </div>
        {props.identity && <IdentityClosing identity={props.identity} />}
        <footer className="site-foot">
          <Link href={`/${club.slug}/privacidad`} prefetch={false}>Aviso de privacidad</Link>
          <Link href={`/panel?club=${club.slug}`} prefetch={false}>Acceso organizador</Link>
        </footer>
      </div>
    </div>
  );
}

function Mark() {
  // Marca genérica: el club puede poner su logotipo (logo_url) cuando lo entregue.
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" className="pl-mark">
      <circle cx="15" cy="15" r="14" />
      <circle cx="15" cy="15" r="9" fill="none" />
      <path d="M11 8.5V21.5M15 6V24M19 8.5V21.5M7 15H23" />
    </svg>
  );
}

// ─── Reserva de cancha ──────────────────────────────────────────────────────
function CourtBooking({ variant, club, days, courts, identity }: Parameters<typeof PlanFlow>[0]) {
  const arena = variant === "arena";
  const tz = club.timeZone;
  const [day, setDay] = useState(days[0].date);
  const [duration, setDuration] = useState(club.durations.includes(90) ? 90 : club.durations[0]);
  // Los horarios se guardan con el día y la duración que los pidió: si no coinciden, se están cargando.
  const [loaded, setLoaded] = useState<{ key: string; slots: CourtSlot[] } | null>(null);
  const [courtId, setCourtId] = useState<string | null>(arena ? null : courts[0]?.id ?? null);
  const [hour, setHour] = useState<string | null>(null);
  const [view, setView] = useState<"mapa" | "lista">("mapa");
  const [picked, setPicked] = useState<{ courtId: string; startsAt: string } | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [offers, setOffers] = useState<EquipmentOffer[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [step, setStep] = useState<"cancha" | "datos">("cancha");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  // El código vale para el apartado en que se aplicó; si la cancha se vuelve a apartar, hay que aplicarlo otra vez.
  const [promo, setPromo] = useState<{ holdId: string; code: string; name: string | null; discountCents: number; priceCents: number } | null>(null);
  const [promoCode, setPromoCode] = useState("");
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const retrying = useRef(false);
  const daysRef = useRoving<HTMLDivElement>({ activate: true });
  const durRef = useRoving<HTMLDivElement>({ activate: true });
  const courtsRef = useRoving<HTMLDivElement>({ activate: true });
  const hoursRef = useRoving<HTMLDivElement>();
  const hourbarRef = useRoving<HTMLDivElement>({ activate: true });
  const modeRef = useRoving<HTMLDivElement>({ activate: true });
  const listRef = useRoving<HTMLUListElement>();
  const nameRef = useRef<HTMLInputElement>(null);
  const firstStep = useRef(true);
  // Al pasar a «Tus datos» el foco va al primer campo; al volver, a la hora elegida.
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    if (step === "datos") nameRef.current?.focus();
    else document.querySelector<HTMLElement>(".pl-hours [aria-pressed=true], .pl-hourbar [aria-pressed=true]")?.focus({ preventScroll: true });
  }, [step]);
  const holdRef = useRef<Hold | null>(null);
  useEffect(() => {
    holdRef.current = hold;
  }, [hold]);

  const slotsKey = `${day}|${duration}`;
  const slots = loaded?.key === slotsKey ? loaded.slots : null;
  const lastKey = useRef(slotsKey);
  // Sin transición: una petición por día y duración; la respuesta vieja se descarta.
  const loadSlots = useCallback(() => {
    const key = `${day}|${duration}`;
    lastKey.current = key;
    getCourtSlots({ venueId: club.venueId, date: day, duration }).then((r) => {
      if (lastKey.current !== key) return;
      if (r.ok) setLoaded({ key, slots: r.data });
      else setError(r.error);
    });
  }, [club.venueId, day, duration]);
  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  const hours = useMemo(() => [...new Set((slots ?? []).map((s) => s.startsAt))], [slots]);
  const at = useCallback((c: string, h: string) => slots?.find((s) => s.courtId === c && s.startsAt === h), [slots]);
  const freeAt = useCallback((h: string) => courts.filter((c) => at(c.id, h)?.isFree).length, [courts, at]);
  const shownHour = hour && hours.includes(hour) ? hour : hours.find((h) => freeAt(h) > 0) ?? hours[0] ?? null;

  const dropHold = useCallback(() => {
    const h = holdRef.current;
    if (h) void releaseHold({ holdId: h.holdId, holdToken: h.holdToken });
    setHold(null);
    setPicked(null);
    setOffers([]);
    setQty({});
    setNotice(null);
  }, []);

  const lostHold = useCallback(
    (message: string) => {
      setHold(null);
      setPicked(null);
      setOffers([]);
      setNotice(null);
      setStep("cancha");
      setError(message);
      loadSlots();
    },
    [loadSlots],
  );

  useEffect(() => {
    if (!hold) return;
    if (secondsLeft > 0) {
      const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
      return () => clearTimeout(t);
    }
    if (retrying.current) return;
    retrying.current = true;
    retryHold({ holdId: hold.holdId, holdToken: hold.holdToken }).then((r) => {
      retrying.current = false;
      if (r.ok) {
        setSecondsLeft(r.data.secondsLeft);
        setNotice("Se acabó el tiempo, pero la cancha seguía libre: te la guardamos un poco más.");
      } else lostHold(r.error);
    });
  }, [hold, secondsLeft, lostHold]);

  function pick(cId: string, startsAt: string) {
    if (picked?.courtId === cId && picked.startsAt === startsAt) return;
    setError(null);
    dropHold();
    setCourtId(cId);
    setHour(startsAt);
    setPicked({ courtId: cId, startsAt });
    startTransition(async () => {
      const r = await holdChosenCourt({ venueId: club.venueId, courtId: cId, startsAt, duration });
      if (!r.ok) {
        setPicked(null);
        setError(r.error);
        loadSlots();
        return;
      }
      setHold(r.data);
      setSecondsLeft(r.data.secondsLeft);
      const e = await getHoldEquipment({ holdId: r.data.holdId, holdToken: r.data.holdToken });
      if (e.ok) setOffers(e.data);
    });
  }

  function pickHour(e: React.MouseEvent<HTMLButtonElement>) {
    const h = e.currentTarget.dataset.h;
    if (h && courtId) pick(courtId, h);
  }

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!hold) return;
    setError(null);
    const items = Object.entries(qty).filter(([, n]) => n > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
    startTransition(async () => {
      const r = await submitBookingWithEquipment({ holdId: hold.holdId, holdToken: hold.holdToken, name, phone, acceptedPolicy: accepted, items });
      if (r && !r.ok) {
        if (/liberó|ya no está apartada/.test(r.error)) lostHold(r.error);
        else setError(r.error);
      }
    });
  }

  const selectedDay = days.find((d) => d.date === day) ?? days[0];
  const court = courts.find((c) => c.id === (picked?.courtId ?? courtId));
  const extras = offers.reduce((t, o) => t + (qty[o.itemId] ?? 0) * o.priceCents, 0);
  const promoOn = hold && promo?.holdId === hold.holdId ? promo : null;
  const rent = promoOn ? promoOn.priceCents : hold?.priceCents ?? 0;

  function applyPromo(code: string) {
    if (!hold) return;
    setPromoMsg(null);
    startTransition(async () => {
      const r = await applyPromoCode({ holdId: hold.holdId, holdToken: hold.holdToken, code });
      if (!r.ok) { setPromoMsg(r.error); return; }
      setPromo(r.data.discountCents > 0 ? { holdId: hold.holdId, code: code.toUpperCase(), name: r.data.name, discountCents: r.data.discountCents, priceCents: r.data.priceCents } : null);
      if (!code) setPromoCode("");
    });
  }
  const deposit = hold ? depositFor(club.deposit, rent) : 0;

  const summary = hold && picked && (
    <ul className="pl-rows">
      <li><span>{selectedDay.long}</span><b>{timeIn(picked.startsAt, tz)} a {endTime(picked.startsAt, duration, tz)}</b></li>
      <li><span>Cancha</span><b>{hold.courtLabel}</b></li>
      <li><span>Renta {duration} min</span><b>{money(rent + (promoOn?.discountCents ?? 0))}</b></li>
      {promoOn && <li className="pl-promo-row"><span>Código {promoOn.code}</span><b>−{money(promoOn.discountCents)}</b></li>}
      {offers.filter((o) => qty[o.itemId]).map((o) => (
        <li key={o.itemId}><span>{o.name} × {qty[o.itemId]}</span><b>{money(o.priceCents * qty[o.itemId])}</b></li>
      ))}
      <li><span>Total</span><b>{money(rent + extras)} MXN</b></li>
      {deposit > 0 && <li><span>Anticipo</span><b>{money(deposit)}</b></li>}
      <li><span>Saldo en el club</span><b>{money(rent + extras - deposit)}</b></li>
    </ul>
  );

  const action =
    step === "cancha" ? (
      <>
        <div className="t">{hold ? <><b>{money(rent + extras)}</b><small>MXN</small><div>{deposit > 0 ? `Anticipo ${money(deposit)}` : " "}</div></> : <span className="pl-hint">{arena ? "Elige hora y cancha" : "Elige cancha y hora"}</span>}</div>
        <button type="button" className="pl-cta" disabled={!hold || pending} onClick={() => { setError(null); setStep("datos"); }}>Continuar</button>
      </>
    ) : (
      <>
        <div className="t"><b>{money(deposit > 0 ? deposit : rent + extras)}</b><small>hoy</small><div>{deposit > 0 ? "Anticipo para apartar" : "Sin anticipo"}</div></div>
        <button form="pl-datos" type="submit" className="pl-cta" disabled={pending || !hold}>{pending ? "Apartando…" : "Apartar cancha"}</button>
      </>
    );

  const timer = hold && <span className="pl-timer">{mmss(secondsLeft)}</span>;

  return (
    <main className="pl-main">
      <div className="min-w-0">
        {step === "cancha" ? (
          <>
            {identity?.style === "comunidad" && (() => {
              const i = days.findIndex((d) => d.date === day);
              const h = picked?.startsAt ?? (arena ? shownHour : null);
              const c = hold ? hold.courtLabel : !arena ? courts.find((x) => x.id === courtId)?.label : null;
              return <BookingSentence day={i === 0 ? "hoy" : i === 1 ? "mañana" : `el ${days[i].weekday} ${days[i].day}`} minutes={duration}
                hour={h ? timeIn(h, tz) : null} court={c ? `cancha ${c}` : null} />;
            })()}
            <h2 className="pl-step"><i>1</i>¿Qué día?</h2>
            <div className="pl-days" role="group" aria-label="Día" ref={daysRef}>
              {days.map((d, i) => (
                <button key={d.date} type="button" aria-pressed={day === d.date} onClick={() => { dropHold(); setDay(d.date); setHour(null); }}>
                  <small>{i === 0 ? "Hoy" : i === 1 ? "Mañana" : d.weekday}</small><b>{d.day}</b>
                </button>
              ))}
            </div>
            <h2 className="pl-step"><i>2</i>¿Cuánto tiempo?</h2>
            <div className="pl-seg" role="group" aria-label="Duración" ref={durRef} style={{ gridTemplateColumns: `repeat(${club.durations.length}, 1fr)` }}>
              {club.durations.map((m) => (
                <button key={m} type="button" aria-pressed={duration === m} onClick={() => { dropHold(); setDuration(m); }}>{m} min</button>
              ))}
            </div>

            {error && <p role="alert" className="pl-alert">{error}</p>}
            {slots === null ? (
              <div className="pl-skel" aria-busy="true" aria-label="Buscando horarios">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
            ) : hours.length === 0 ? (
              <p className="pl-muted">No hay horarios este día.</p>
            ) : arena ? (
              <>
                <h2 className="pl-step"><i>3</i>¿A qué hora?</h2>
                <div className="pl-hourbar" role="group" aria-label="Hora" ref={hourbarRef}>
                  {hours.map((h) => {
                    const n = freeAt(h);
                    return (
                      <button key={h} type="button" aria-pressed={shownHour === h} disabled={n === 0} style={{ "--hr": Number(timeIn(h, tz).slice(0, 2)) } as React.CSSProperties} onClick={() => { if (picked && picked.startsAt !== h) dropHold(); setHour(h); }}>
                        <b>{timeIn(h, tz)}</b><small>{n === 0 ? "Llena" : `${n} libre${n > 1 ? "s" : ""}`}</small>
                      </button>
                    );
                  })}
                </div>
                {shownHour && (<>
                  <h2 className="pl-step"><i>4</i>Elige una cancha libre</h2>
                  <div className="pl-mapwrap">
                    {view === "mapa" ? (
                      <ArenaMap
                        courts={courts.map((c) => {
                          const s = at(c.id, shownHour);
                          return { id: c.id, label: c.label, covered: c.covered, state: !s ? "closed" : s.isFree ? "free" : "busy" };
                        })}
                        selected={picked?.courtId ?? null}
                        onPick={(id) => pick(id, shownHour)}
                        hourLabel={timeIn(shownHour, tz)}
                      />
                    ) : (
                      <ul className="pl-list" ref={listRef}>
                        {courts.map((c) => {
                          const s = at(c.id, shownHour);
                          const free = !!s?.isFree;
                          return (
                            <li key={c.id}>
                              <button type="button" disabled={!free} aria-pressed={picked?.courtId === c.id} onClick={() => pick(c.id, shownHour)}>
                                <b>Cancha {c.label}</b>
                                <small>{c.description ?? (c.covered ? "Techada" : "Abierta")}</small>
                                <em>{free ? "Libre" : "Ocupada"}</em>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <div className="pl-mode" role="group" aria-label="Vista" ref={modeRef}>
                      <button type="button" aria-pressed={view === "mapa"} onClick={() => setView("mapa")}>Mapa</button>
                      <button type="button" aria-pressed={view === "lista"} onClick={() => setView("lista")}>Lista</button>
                    </div>
                  </div>
                </>)}
              </>
            ) : (
              <>
                <h2 className="pl-step"><i>3</i>¿En qué cancha?</h2>
                <div className="pl-courts" role="group" aria-label="Cancha" ref={courtsRef}>
                  {courts.map((c) => {
                    const n = hours.filter((h) => at(c.id, h)?.isFree).length;
                    return (
                      <button key={c.id} type="button" aria-pressed={courtId === c.id} onClick={() => { if (courtId !== c.id) dropHold(); setCourtId(c.id); }}>
                        <b>{c.label}</b>
                        <small>{c.description ?? (c.covered ? "Techada" : "Abierta")}</small>
                        <em>{n ? `${n} horarios libres` : "Sin horarios"}</em>
                      </button>
                    );
                  })}
                </div>
                <h2 className="pl-step"><i>4</i>¿A qué hora?</h2>
                <div className="pl-hours" role="group" aria-label="Hora" ref={hoursRef}>
                  {courtId && hours.map((h) => {
                    const s = at(courtId, h);
                    const on = picked?.startsAt === h && picked.courtId === courtId;
                    return (
                      <button key={h} type="button" disabled={!s?.isFree && !on} aria-pressed={on} data-h={h} onClick={pickHour} style={{ "--hr": Number(timeIn(h, tz).slice(0, 2)) } as React.CSSProperties}>
                        <b>{timeIn(h, tz)}</b><small>{on ? "Tuya" : s?.isFree ? (s.priceCents != null ? money(s.priceCents) : "") : "Ocupada"}</small>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {picked && !hold && pending && <p className="pl-muted mt-4">Apartando la cancha…</p>}
            {hold && picked && (
              <div className="pl-hold" role="status">
                <p>
                  Te guardamos la <b>cancha {hold.courtLabel}</b> de {timeIn(picked.startsAt, tz)} a {endTime(picked.startsAt, duration, tz)} por {timer}
                </p>
                {court?.description && <small>{court.description}</small>}
              </div>
            )}
            {notice && <p className="pl-alert ok">{notice}</p>}

            {hold && offers.length > 0 && (
              <div className="pl-gear">
                <p className="pl-q !mt-0">¿Rentas equipo?</p>
                {offers.map((o) => {
                  const n = qty[o.itemId] ?? 0;
                  return (
                    <div key={o.itemId} className="pl-gear-row">
                      <div><b>{o.name}</b><small>{money(o.priceCents)} c/u · {o.free > 0 ? `${o.free} disponibles` : "agotado en este horario"}</small></div>
                      <div className="pl-stepper">
                        <button type="button" aria-label={`Quitar ${o.name}`} disabled={n === 0} onClick={() => setQty({ ...qty, [o.itemId]: n - 1 })}>−</button>
                        <b aria-live="polite">{n}</b>
                        <button type="button" aria-label={`Agregar ${o.name}`} disabled={n >= Math.min(o.free, 8)} onClick={() => setQty({ ...qty, [o.itemId]: n + 1 })}>+</button>
                      </div>
                    </div>
                  );
                })}
                <small className="pl-muted">El equipo se paga en el club; no cambia el anticipo.</small>
              </div>
            )}
          </>
        ) : (
          <form id="pl-datos" onSubmit={submit} className="pl-form" onKeyDown={(e) => { if (e.key === "Escape") setStep("cancha"); }}>
            <button type="button" className="pl-back" onClick={() => setStep("cancha")}>‹ Cambiar cancha u horario</button>
            <h2>Tus datos</h2>
            {hold && <p className="pl-muted md:hidden">Te guardamos la cancha {timer}</p>}
            {notice && <p className="pl-alert ok">{notice}</p>}
            <label className="pl-field"><span>Nombre</span><input ref={nameRef} required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="pl-field"><span>WhatsApp</span><input required inputMode="tel" autoComplete="tel" placeholder="999 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            {club.promoCodes && (
              <div className="pl-field pl-code">
                <span>Código de promoción</span>
                {promoOn ? (
                  <p className="pl-code-on">{promoOn.code}{promoOn.name ? ` · ${promoOn.name}` : ""}: −{money(promoOn.discountCents)} <button type="button" className="pl-link" disabled={pending} onClick={() => applyPromo("")}>Quitar</button></p>
                ) : (
                  <div className="pl-code-row">
                    <input value={promoCode} onChange={(e) => setPromoCode(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 20))} placeholder="Opcional" autoCapitalize="characters" aria-label="Código de promoción" />
                    <button type="button" className="pl-org" disabled={pending || !promoCode} onClick={() => applyPromo(promoCode)}>Aplicar</button>
                  </div>
                )}
                {promoMsg && <small role="alert" className="pl-code-err">{promoMsg}</small>}
              </div>
            )}
            {summary && <div className="pl-card md:hidden">{summary}</div>}
            <label className="pl-check">
              <input type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>{club.cancellationPolicy ?? "Acepto las condiciones del club para reservar y cancelar."}</span>
            </label>
            <p className="pl-muted pl-privacy">Usamos tu nombre y WhatsApp solo para tu reserva. <a href={`/${club.slug}/privacidad`} target="_blank">Aviso de privacidad</a></p>
            {error && <p role="alert" className="pl-alert">{error}</p>}
          </form>
        )}
      </div>

      <aside className="hidden md:block" aria-label="Tu reserva">
        <div className="pl-card pl-side">
          <p className="pl-kicker">Tu reserva</p>
          {summary ?? <p className="pl-muted py-3">{arena ? "Elige la hora y toca una cancha libre en el mapa. Te la guardamos mientras completas tus datos." : "Elige la cancha y la hora. Te la guardamos mientras completas tus datos."}</p>}
          {hold && <p className="pl-muted">Te la guardamos {timer}</p>}
          <div className="pl-side-cta">{action}</div>
        </div>
      </aside>

      <footer className="pl-bar md:hidden">
        <div className="mx-auto flex max-w-[520px] items-center justify-between gap-3 px-[18px] pt-3.5 pb-[18px]">{action}</div>
      </footer>
    </main>
  );
}

// ─── Clases ─────────────────────────────────────────────────────────────────
function Classes({ club, classes, sessions }: { club: PlanClub; classes: PlanClass[]; sessions: PlanSession[] }) {
  const tz = club.timeZone;
  const [open, setOpen] = useState<PlanSession | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState<{ code: string; s: PlanSession } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dayFmt = new Intl.DateTimeFormat("es-MX", { timeZone: tz, weekday: "short", day: "numeric", month: "short" });

  if (!classes.length) return <main className="pl-main"><p className="pl-muted">El club todavía no publica clases.</p></main>;

  function enroll(e: React.FormEvent) {
    e.preventDefault();
    if (!open) return;
    setError(null);
    startTransition(async () => {
      const r = await enrollInClass({ classId: open.classId, date: open.date, name, phone });
      if (r.ok) { setDone({ code: r.data.code, s: open }); setOpen(null); }
      else setError(r.error);
    });
  }

  return (
    <main className="pl-main one">
      <div>
        <h2 className="pl-h2">Clases de la semana</h2>
        <p className="pl-muted">Grupos pequeños con profesor. Aparta tu lugar y paga en el club.</p>
        {done && (
          <div className="pl-done" role="status">
            <b>Tu lugar quedó apartado</b>
            <span>{classes.find((k) => k.id === done.s.classId)?.title}, {dayFmt.format(new Date(done.s.startsAt))} a las {timeIn(done.s.startsAt, tz)}. Código {done.code}.</span>
          </div>
        )}
        {classes.map((k) => {
          const ss = sessions.filter((s) => s.classId === k.id).slice(0, 4);
          return (
            <article key={k.id} className="pl-class">
              <header>
                <div><b>{k.title}</b><small>{[k.level, `con ${k.coach}`, k.courtLabel ? `cancha ${k.courtLabel}` : null].filter(Boolean).join(" · ")}</small></div>
                <em>{money(k.priceCents)}</em>
              </header>
              <div className="pl-sessions">
                {ss.length === 0 && <small className="pl-muted">Sin fechas próximas.</small>}
                {ss.map((s) => (
                  <button key={s.date} type="button" disabled={s.spotsLeft <= 0} aria-pressed={open?.classId === s.classId && open.date === s.date}
                    onClick={() => { setOpen(s); setDone(null); setError(null); }}>
                    <b>{dayFmt.format(new Date(s.startsAt))} · {timeIn(s.startsAt, tz)}</b>
                    <small>{s.spotsLeft <= 0 ? "Llena" : s.spotsLeft === 1 ? "Último lugar" : `${s.spotsLeft} lugares`}</small>
                  </button>
                ))}
              </div>
              {open && open.classId === k.id && (
                <form className="pl-inline" onSubmit={enroll}>
                  <label className="pl-field"><span>Nombre</span><input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
                  <label className="pl-field"><span>WhatsApp</span><input required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="999 123 4567" autoComplete="tel" /></label>
                  {error && <p role="alert" className="pl-alert">{error}</p>}
                  <button className="pl-cta w-full" disabled={pending}>{pending ? "Apartando…" : "Apartar mi lugar"}</button>
                </form>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}

// ─── Torneos por parejas (Arena) ────────────────────────────────────────────
function Tournaments({ tournaments, brackets, tz }: { tournaments: PlanTournament[]; brackets: PlanBracket[]; tz: string }) {
  const [cat, setCat] = useState<string | null>(null);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fmt = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!cat) return setError("Elige una categoría.");
    setError(null);
    startTransition(async () => {
      const r = await registerPair({ categoryId: cat, player1: p1, player2: p2, phone });
      if (r.ok) setDone(r.data.code);
      else setError(r.error);
    });
  }

  return (
    <main className="pl-main one">
      <div>
        {brackets.map((b) => (
          <section key={b.key} className="pl-bk">
            <h2 className="pl-h2">{b.tournament} · {b.category}</h2>
            <p className="pl-muted">Resultados capturados por el club. Última actualización: {new Intl.DateTimeFormat("es-MX", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(b.updatedAt))}</p>
            <Bracket matches={b.matches} />
          </section>
        ))}
        {tournaments.length > 0 && <>
        {tournaments.map((t) => (
          <section key={t.id}>
            <h2 className="pl-h2">{t.name}</h2>
            <p className="pl-muted first-letter:uppercase">{fmt.format(new Date(`${t.startsOn}T12:00:00Z`))} · {money(t.entryCents)} por pareja</p>
            {t.description && <p className="pl-desc">{t.description}</p>}
            <div className="pl-cups">
              {t.categories.map((k) => {
                const full = k.taken >= k.capacity;
                return (
                  <button key={k.id} type="button" disabled={full} aria-pressed={cat === k.id} onClick={() => { setCat(k.id); setDone(null); }}>
                    <span><b>{k.name}</b><small>{full ? "Llena" : `${k.taken} de ${k.capacity} parejas`}</small></span>
                    <i><em style={{ width: `${Math.round((k.taken / k.capacity) * 100)}%` }} /></i>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {done ? (
          <div className="pl-done" role="status">
            <b>Pareja inscrita</b>
            <span>Código {done}. La inscripción se paga en recepción antes del torneo.</span>
          </div>
        ) : (
          <form className="pl-inline" onSubmit={submit}>
            <p className="pl-q !mt-2">Inscribe a tu pareja</p>
            <label className="pl-field"><span>Jugador 1</span><input required minLength={2} maxLength={80} value={p1} onChange={(e) => setP1(e.target.value)} /></label>
            <label className="pl-field"><span>Jugador 2</span><input required minLength={2} maxLength={80} value={p2} onChange={(e) => setP2(e.target.value)} /></label>
            <label className="pl-field"><span>WhatsApp de contacto</span><input required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="999 123 4567" /></label>
            {error && <p role="alert" className="pl-alert">{error}</p>}
            <button className="pl-cta w-full" disabled={pending || !cat}>{pending ? "Inscribiendo…" : cat ? "Inscribir pareja" : "Elige una categoría"}</button>
          </form>
        )}
        </>}
      </div>
    </main>
  );
}

// ─── Turno fijo pedido en línea (P49) ───────────────────────────────────────
const WEEK: [number, string][] = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]];

function FixedRequest({ club, hours }: { club: PlanClub; hours: PlanHours[] }) {
  const open = WEEK.filter(([w]) => hours.some((h) => h.weekday === w));
  const [weekday, setWeekday] = useState(open.find(([w]) => w === 2)?.[0] ?? open[0]?.[0] ?? 1);
  const [duration, setDuration] = useState(club.durations.includes(90) ? 90 : club.durations[0]);
  const [time, setTime] = useState("20:00");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState<{ code: string; priceCents: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Horas de inicio posibles ese día: cada 30 min, terminando antes del cierre.
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const times = hours.filter((h) => h.weekday === weekday).flatMap((h) => {
    const a = toMin(h.opens);
    const b = toMin(h.closes) <= a ? 24 * 60 : toMin(h.closes);
    const out: string[] = [];
    for (let m = a; m + duration <= b; m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    return out;
  });
  const chosen = times.includes(time) ? time : times.find((t) => t >= "19:00") ?? times[0] ?? "";
  const dayName = WEEK.find(([w]) => w === weekday)?.[1] ?? "";

  function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await requestFixedSlot({ venueId: club.venueId, weekday, time: chosen, duration, name, phone, note: note || undefined });
      if (r.ok) setDone(r.data); else setError(r.error);
    });
  }

  return (
    <main className="pl-main one">
      <div>
        <h2 className="pl-h2">¿Juegas cada semana?</h2>
        <p className="pl-muted">Pide tu turno fijo: la misma hora cada semana. El club revisa que haya cancha y te confirma por WhatsApp. Mientras tanto no se aparta nada.</p>
        {done ? (
          <div className="pl-done" role="status">
            <b>Solicitud enviada</b>
            <span>{dayName} a las {chosen}, {duration} min. {money(done.priceCents)} por fecha, se paga en el club. Código {done.code}. Te escribimos al {phone.replace(/\D/g, "").slice(-10)}.</span>
          </div>
        ) : (
          <form className="pl-fixed" onSubmit={send}>
            <fieldset className="pl-field"><legend>Día</legend>
              <div className="pl-chips">{open.map(([w, n]) => <button key={w} type="button" aria-pressed={weekday === w} onClick={() => setWeekday(w)}>{n.slice(0, 3)}</button>)}</div>
            </fieldset>
            <div className="pl-fixed-row">
              <label className="pl-field"><span>Hora</span>
                <select value={chosen} onChange={(e) => setTime(e.target.value)}>{times.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              </label>
              <label className="pl-field"><span>Duración</span>
                <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{club.durations.map((m) => <option key={m} value={m}>{m} min</option>)}</select>
              </label>
            </div>
            <label className="pl-field"><span>Nombre</span><input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
            <label className="pl-field"><span>WhatsApp</span><input required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="999 123 4567" autoComplete="tel" /></label>
            <label className="pl-field"><span>Nota para el club</span><input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional: cancha preferida, desde cuándo…" /></label>
            {error && <p role="alert" className="pl-alert">{error}</p>}
            <button className="pl-cta w-full" disabled={pending || !chosen}>{pending ? "Enviando…" : `Pedir ${dayName.toLowerCase()} a las ${chosen}`}</button>
          </form>
        )}
      </div>
    </main>
  );
}

// ─── Promociones de horario (se muestran; el precio ya viene rebajado) ─────
const DAY_SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
function daysLabel(w: number[]) {
  const set = [...w].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const key = set.join(",");
  if (key === "1,2,3,4,5") return "Lunes a viernes";
  if (key === "6,0") return "Sábado y domingo";
  if (set.length === 7) return "Todos los días";
  return set.map((d) => DAY_SHORT[d]).join(", ");
}
function PromoBanner({ promos }: { promos: PlanPromo[] }) {
  if (!promos.length) return null;
  return (
    <ul className="pl-promos" aria-label="Promociones">
      {promos.map((p, i) => (
        <li key={i}>
          <b>{p.percentOff ? `−${p.percentOff} %` : `−${money(p.amountOffCents ?? 0)}`}</b>
          <span>{p.name}</span>
          <small>{daysLabel(p.weekdays)}, de {p.starts} a {p.ends}. Ya incluido en el precio.</small>
        </li>
      ))}
    </ul>
  );
}

// Menú de la cocina del club: solo para consultar (no se ordena ni se reserva mesa desde aquí).
function KitchenMenu({ kitchen }: { kitchen: PlanKitchen }) {
  const sections: [string, PlanKitchen["items"]][] = [];
  for (const it of kitchen.items) {
    const last = sections.at(-1);
    if (last && last[0] === it.section) last[1].push(it); else sections.push([it.section, [it]]);
  }
  return (
    <section className="pl-kitchen" style={kitchen.accent ? ({ "--kitchen": kitchen.accent } as React.CSSProperties) : undefined}>
      {kitchen.photo && <img className="pl-k-photo" src={kitchen.photo} alt="" />}
      <header className="pl-k-head">
        <p className="pl-k-kicker">Dentro del club</p>
        <h2>{kitchen.name}</h2>
        {kitchen.tagline && <p className="pl-k-tag">{kitchen.tagline}</p>}
        {kitchen.hours && <p className="pl-k-hours">{kitchen.hours}</p>}
      </header>
      {sections.map(([name, items]) => (
        <div key={name} className="pl-k-sec">
          <h3>{name}</h3>
          <ul>
            {items.map((it) => (
              <li key={it.id}>
                <div><b>{it.name}</b>{it.description && <span>{it.description}</span>}</div>
                {it.priceCents != null && <em>{money(it.priceCents)}</em>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="pl-k-note">{kitchen.note ?? "Pide en la barra del club."}</p>
    </section>
  );
}

// ¿Está abierta la cocina ahora? Se calcula en el navegador, con la hora del club.
function useOpenNow(tz: string, opens: string | null, closes: string | null) {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [tz]);
  if (!now || !opens || !closes) return null;
  return now >= opens.slice(0, 5) && now < closes.slice(0, 5);
}

// Portada de la cocina en la página del club: invita a ver el menú (no se ordena desde aquí).
function KitchenTeaser({ kitchen, tz, onOpen }: { kitchen: PlanKitchen; tz: string; onOpen: () => void }) {
  const open = useOpenNow(tz, kitchen.opens, kitchen.closes);
  const dishes = kitchen.items.slice(0, 3).map((i) => i.name);
  return (
    <section className="pl-kt" aria-labelledby="pl-kt-t" style={kitchen.accent ? ({ "--kitchen": kitchen.accent } as React.CSSProperties) : undefined}>
      {kitchen.photo && <img src={kitchen.photo} alt="" className="pl-kt-photo" />}
      <div className="pl-kt-in">
        {open !== null && kitchen.opens && kitchen.closes && (
          <p className={`pl-kt-state ${open ? "on" : ""}`}><i />{open ? `Abierto hasta las ${kitchen.closes.slice(0, 5)}` : `Abre a las ${kitchen.opens.slice(0, 5)}`}</p>
        )}
        <h2 id="pl-kt-t">{kitchen.name}</h2>
        {kitchen.tagline && <p className="pl-kt-tag">{kitchen.tagline}</p>}
        <p className="pl-kt-dishes">{dishes.join(" · ")}</p>
        <button type="button" className="pl-kt-btn" onClick={onOpen}>Ver el menú</button>
      </div>
    </section>
  );
}
