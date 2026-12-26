"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ClubHero, Steps } from "@/components/club-hero";
import { BookingSentence, IdentityClosing, IdentityHero, type ClubIdentity } from "@/components/club-identity";
import { money, timeIn } from "@/lib/format";
import { useRoving } from "@/lib/use-roving";
import { getSlots, holdCourt, releaseHold, retryHold, submitBooking, type Hold, type Slot } from "./actions";

type Club = {
  slug: string;
  name: string;
  color: string;
  timeZone: string;
  city: string | null;
  venueId: string;
  durations: number[];
  cancellationPolicy: string | null;
  tagline?: string | null;
  accent?: string;
};
type Day = { date: string; weekday: string; day: number; month: string; long: string };

function endTime(startsAt: string, minutes: number, tz: string) {
  return timeIn(new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString(), tz);
}

function mmss(s: number) {
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function BookingFlow({ club, days, identity }: { club: Club; days: Day[]; identity?: ClubIdentity | null }) {
  const tz = club.timeZone;
  const [day, setDay] = useState(days[0].date);
  const [duration, setDuration] = useState(club.durations.includes(90) ? 90 : club.durations[0]);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [step, setStep] = useState<"hora" | "datos">("hora");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Lo escrito se conserva aunque venza la retención (P45).
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [pending, startTransition] = useTransition();
  const retrying = useRef(false);
  const daysRef = useRoving<HTMLDivElement>({ activate: true });
  const durRef = useRoving<HTMLDivElement>({ activate: true });
  const hoursRef = useRoving<HTMLDivElement>();
  const nameRef = useRef<HTMLInputElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    if (step === "datos") nameRef.current?.focus();
    else document.querySelector<HTMLElement>(".d-hours [aria-pressed=true]")?.focus({ preventScroll: true });
  }, [step]);
  const holdRef = useRef<Hold | null>(null);
  useEffect(() => {
    holdRef.current = hold;
  }, [hold]);

  const loadSlots = useCallback(() => {
    startTransition(async () => {
      const r = await getSlots({ venueId: club.venueId, date: day, duration });
      if (r.ok) setSlots(r.data);
      else setError(r.error);
    });
  }, [club.venueId, day, duration]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  const dropHold = useCallback(() => {
    const h = holdRef.current;
    if (h) void releaseHold({ holdId: h.holdId, holdToken: h.holdToken });
    setHold(null);
    setPicked(null);
    setNotice(null);
  }, []);

  const lostHold = useCallback(
    (message: string) => {
      setHold(null);
      setPicked(null);
      setNotice(null);
      setStep("hora");
      setError(message);
      loadSlots();
    },
    [loadSlots],
  );

  // Contador de la retención y reintento único al vencer (P45, P74).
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
      } else {
        lostHold(r.error);
      }
    });
  }, [hold, secondsLeft, lostHold]);

  function changeDay(d: string) {
    dropHold();
    setDay(d);
  }
  function changeDuration(m: number) {
    dropHold();
    setDuration(m);
  }

  // P45 · Al tocar la hora se aparta la primera cancha compatible (P47) y arranca el contador.
  function pick(slot: Slot) {
    if (picked?.startsAt === slot.startsAt) return;
    setError(null);
    dropHold();
    setPicked(slot);
    startTransition(async () => {
      const r = await holdCourt({ venueId: club.venueId, startsAt: slot.startsAt, duration });
      if (!r.ok) {
        setPicked(null);
        setError(r.error);
        loadSlots();
        return;
      }
      setHold(r.data);
      setSecondsLeft(r.data.secondsLeft);
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!hold) return;
    setError(null);
    startTransition(async () => {
      const r = await submitBooking({ holdId: hold.holdId, holdToken: hold.holdToken, name, phone, acceptedPolicy: accepted });
      // Si todo sale bien, el servidor lleva al folio.
      if (r && !r.ok) {
        if (/liberó|ya no está apartada/.test(r.error)) lostHold(r.error);
        else setError(r.error);
      }
    });
  }

  const selectedDay = days.find((d) => d.date === day) ?? days[0];
  const price = hold?.priceCents ?? picked?.priceCents ?? null;
  // El anticipo lo calcula la base de datos (una sola fuente con el folio).
  const deposit = picked?.depositCents ?? 0;
  const cityShort = club.city?.split(",")[0] ?? null;

  const summaryRows = hold && picked && (
    <ul className="d-rows">
      <li><span>{selectedDay.long}</span><b>{timeIn(picked.startsAt, tz)} a {endTime(picked.startsAt, duration, tz)}</b></li>
      <li><span>Cancha</span><b>{hold.courtLabel}</b></li>
      <li><span>Renta {duration} min</span><b>{money(hold.priceCents)}</b></li>
      <li><span>Total</span><b>{money(hold.priceCents)} MXN</b></li>
      {deposit > 0 && <li><span>Anticipo</span><b>{money(deposit)}</b></li>}
      <li><span>Saldo en el club</span><b>{money(hold.priceCents - deposit)}</b></li>
    </ul>
  );

  const action =
    step === "hora" ? (
      <>
        <div className="t">
          {price != null && hold ? <><b>{money(price)}</b><small>MXN</small>
          <div>{deposit > 0 ? `Anticipo ${money(deposit)}` : "\u00a0"}</div></> : <span className="d-hint">Elige día y hora</span>}
        </div>
        <button type="button" className="d-cta" disabled={!hold || pending} onClick={() => { setError(null); setStep("datos"); }}>
          Continuar
        </button>
      </>
    ) : (
      <>
        <div className="t">
          <b>{money(deposit > 0 ? deposit : price ?? 0)}</b><small>hoy</small>
          <div>{deposit > 0 ? "Anticipo para apartar" : "Sin anticipo"}</div>
        </div>
        <button form="datos" type="submit" className="d-cta" disabled={pending || !hold}>
          {pending ? "Apartando…" : "Apartar cancha"}
        </button>
      </>
    );

  return (
    <div className="directa min-h-dvh" data-style={identity?.style} style={{ "--brand": club.color, "--accent": club.accent } as React.CSSProperties}>
      <div className="mx-auto flex min-h-dvh max-w-[460px] flex-col bg-[#fbfcfb] md:max-w-none">
        {identity ? (
          <IdentityHero identity={identity} slug={club.slug} name={club.name} city={club.city} tagline={club.tagline ?? null} myBookings={false} />
        ) : <ClubHero
          slug={club.slug}
          name={club.name}
          city={club.city}
          title="Reserva tu cancha"
          lead={`${cityShort ? `En ${cityShort}. ` : ""}Elige la hora y te guardamos la cancha mientras completas tus datos.`}
        />}

        <main id="reservar" className="d-main flex-1 px-[18px] pb-32 md:pb-14">
          <div className="min-w-0">
          <Steps current={step === "hora" ? 1 : 2} />
          {step === "hora" ? (
            <>
              {identity?.style === "comunidad" && (
                <BookingSentence
                  day={dayWord(selectedDay, days)}
                  minutes={duration}
                  hour={picked ? timeIn(picked.startsAt, tz) : null}
                  court={hold ? `cancha ${hold.courtLabel}` : picked ? "primera libre" : null}
                />
              )}
              <div className="d-sub">
                <b className="capitalize">{selectedDay.month}</b>
                <span>{cityShort ? `Hora de ${cityShort}` : "Hora del club"}</span>
              </div>
              <div className="d-strip -mx-[18px] overflow-x-auto px-[18px] [scrollbar-width:none] md:mx-0 md:overflow-visible md:px-0">
                <div ref={daysRef} role="group" aria-label="Día" className="grid auto-cols-[calc((100%-24px)/5)] grid-flow-col gap-1.5 md:grid-flow-row md:grid-cols-7 md:gap-2">
                  {days.map((d, i) => (
                    <button key={d.date} type="button" aria-pressed={day === d.date} onClick={() => changeDay(d.date)}
                      className={`d-day ${day === d.date ? "d-on" : ""}`}>
                      <small className="capitalize">{i === 0 ? "Hoy" : i === 1 ? "Mañana" : d.weekday}</small>
                      <b>{d.day}</b>
                    </button>
                  ))}
                </div>
              </div>

              <div ref={durRef} role="group" aria-label="Duración" className="d-dur" style={{ gridTemplateColumns: `repeat(${club.durations.length}, 1fr)` }}>
                {club.durations.map((m) => (
                  <button key={m} type="button" aria-pressed={duration === m} onClick={() => changeDuration(m)}>{m} min</button>
                ))}
              </div>

              <h2 className="d-q">¿A qué hora quieres jugar?</h2>
              {error && <p role="alert" className="d-alert">{error}</p>}
              {slots === null ? (
                <div className="d-skel" aria-busy="true" aria-label="Buscando horarios">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
              ) : slots.length === 0 ? (
                <p className="text-sm text-[#6b7a72]">No hay horarios este día.</p>
              ) : (
                <div ref={hoursRef} role="group" aria-label="Hora" className="d-hours grid grid-cols-4 gap-2 md:grid-cols-5 lg:grid-cols-6">
                  {slots.map((s) => {
                    const on = picked?.startsAt === s.startsAt;
                    const full = !on && (s.freeCourts === 0 || s.priceCents == null);
                    const left = full ? "Llena" : on ? "Tuya" : s.freeCourts === 1 ? "Última" : `${s.freeCourts} libres`;
                    return (
                      <button key={s.startsAt} type="button" disabled={full} aria-pressed={on} onClick={() => pick(s)}
                        style={{ "--hr": Number(timeIn(s.startsAt, tz).slice(0, 2)) } as React.CSSProperties}
                        className={`d-h ${on ? "d-on" : ""} ${!full && !on && s.freeCourts === 1 ? "d-last" : ""}`}>
                        <b>{timeIn(s.startsAt, tz)}</b>
                        <small>{left}</small>
                      </button>
                    );
                  })}
                </div>
              )}

              {picked && hold && (
                <div className="d-assign" role="status">
                  <span>
                    Te asignamos la <b>cancha {hold.courtLabel}</b>, la primera libre de {timeIn(picked.startsAt, tz)} a{" "}
                    {endTime(picked.startsAt, duration, tz)}. Te la guardamos <span className="d-timer">{mmss(secondsLeft)}</span>
                  </span>
                </div>
              )}
              {picked && !hold && pending && <p className="mt-4 text-sm text-[#6b7a72]">Apartando la cancha…</p>}
              {notice && <p className="d-alert !bg-[#e3f5ec] !text-[#0a5a3c]">{notice}</p>}
            </>
          ) : (
            <form id="datos" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape") setStep("hora"); }}>
              <button type="button" className="d-back" onClick={() => setStep("hora")}>‹ Cambiar horario</button>
              <h2 className="d-h2 !mt-1">Tus datos</h2>
              {hold && (
                <p className="mb-3 text-sm md:hidden">
                  Te guardamos la cancha <span className="d-timer">{mmss(secondsLeft)}</span>
                </p>
              )}
              {notice && <p className="d-alert !bg-[#e3f5ec] !text-[#0a5a3c]">{notice}</p>}
              <label className="d-field">
                <span>Nombre</span>
                <input ref={nameRef} required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="d-field">
                <span>WhatsApp</span>
                <input required inputMode="tel" autoComplete="tel" placeholder="999 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>

              {summaryRows && <div className="d-card md:hidden">{summaryRows}</div>}

              <label className="flex gap-3 text-sm">
                <input type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[var(--brand)]" />
                <span>{club.cancellationPolicy ?? "Acepto las condiciones del club para reservar y cancelar."}</span>
              </label>
              <p className="text-[13px] text-[#6b7a72]">Usamos tu nombre y WhatsApp solo para tu reserva. <a href={`/${club.slug}/privacidad`} className="underline" target="_blank">Aviso de privacidad</a></p>
              {error && <p role="alert" className="d-alert">{error}</p>}
            </form>
          )}
          </div>

          <aside className="hidden md:block" aria-label="Tu reserva">
            <div className="d-card d-side">
              <p className="d-kicker">Tu reserva</p>
              {summaryRows ?? (
                <p className="py-3 text-sm text-[#6b7a72]">
                  Elige el día, la duración y la hora. Te asignamos la primera cancha libre y te la guardamos mientras completas tus datos.
                </p>
              )}
              {hold && (
                <p className="mt-1 text-sm">Te la guardamos <span className="d-timer">{mmss(secondsLeft)}</span></p>
              )}
              <div className="d-side-cta">{action}</div>
            </div>
          </aside>
        </main>
        {identity && <IdentityClosing identity={identity} />}
        <footer className="site-foot mb-24 md:mb-0">
          <a href={`/${club.slug}/privacidad`}>Aviso de privacidad</a>
          <a href={`/panel?club=${club.slug}`}>Acceso organizador</a>
        </footer>

        <footer className="d-bar fixed inset-x-0 bottom-0 md:hidden">
          <div className="mx-auto flex max-w-[460px] items-center justify-between gap-3 px-[18px] pt-3.5 pb-[18px]">{action}</div>
        </footer>
      </div>
    </div>
  );
}

function dayWord(d: Day, days: Day[]) {
  const i = days.indexOf(d);
  return i === 0 ? "hoy" : i === 1 ? "mañana" : `el ${d.weekday} ${d.day}`;
}
