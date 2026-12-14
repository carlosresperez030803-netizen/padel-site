"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { money, timeIn } from "@/lib/format";
import { getSlots, holdCourt, releaseHold, retryHold, submitBooking, type Hold, type Slot } from "./actions";

type Club = {
  name: string;
  color: string;
  timeZone: string;
  venueId: string;
  venueName: string;
  durations: number[];
  depositMode: "fixed" | "percent" | "none";
  depositFixedCents: number | null;
  depositPercent: number | null;
  cancellationPolicy: string | null;
};
type Day = { date: string; weekday: string; day: number };

function depositFor(club: Club, priceCents: number) {
  if (club.depositMode === "fixed") return Math.min(club.depositFixedCents ?? 0, priceCents);
  if (club.depositMode === "percent")
    return Math.min(priceCents, Math.ceil((priceCents * (club.depositPercent ?? 0)) / 100 / 100) * 100);
  return 0;
}

function endTime(startsAt: string, minutes: number, tz: string) {
  return timeIn(new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString(), tz);
}

export function BookingFlow({ club, days }: { club: Club; days: Day[] }) {
  const [day, setDay] = useState(days[0].date);
  const [duration, setDuration] = useState(club.durations.includes(90) ? 90 : club.durations[0]);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Los datos del jugador se conservan aunque venza la retención (P45).
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [pending, startTransition] = useTransition();
  const retrying = useRef(false);

  const loadSlots = useCallback(() => {
    startTransition(async () => {
      const r = await getSlots({ venueId: club.venueId, date: day, duration });
      if (r.ok) setSlots(r.data);
      else setError(r.error);
    });
  }, [club.venueId, day, duration]);

  useEffect(() => {
    if (!hold) loadSlots();
  }, [hold, loadSlots]);

  const backToHours = useCallback((message: string) => {
    setHold(null);
    setPicked(null);
    setNotice(null);
    setError(message);
  }, []);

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
        backToHours(r.error);
      }
    });
  }, [hold, secondsLeft, backToHours]);

  function pick(slot: Slot) {
    setError(null);
    setPicked(slot);
  }

  function continueToDetails() {
    if (!picked) return;
    setError(null);
    startTransition(async () => {
      const r = await holdCourt({ venueId: club.venueId, startsAt: picked.startsAt, duration });
      if (!r.ok) {
        setError(r.error);
        loadSlots();
        return;
      }
      setHold(r.data);
      setSecondsLeft(r.data.secondsLeft);
    });
  }

  function cancelHold() {
    if (hold) void releaseHold({ holdId: hold.holdId, holdToken: hold.holdToken });
    setHold(null);
    setPicked(null);
    setNotice(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!hold) return;
    setError(null);
    startTransition(async () => {
      const r = await submitBooking({ holdId: hold.holdId, holdToken: hold.holdToken, name, phone, acceptedPolicy: accepted });
      // Si todo sale bien, el servidor redirige al folio.
      if (r && !r.ok) {
        if (/liberó|ya no está apartada/.test(r.error)) backToHours(r.error);
        else setError(r.error);
      }
    });
  }

  const tz = club.timeZone;
  const price = hold?.priceCents ?? picked?.priceCents ?? null;
  const deposit = price != null ? depositFor(club, price) : null;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  return (
    <div className="min-h-dvh bg-[#fbfcfb] text-[#0f2a1e]" style={{ "--brand": club.color } as React.CSSProperties}>
      <div className="mx-auto flex min-h-dvh max-w-md flex-col">
        <header className="flex items-center justify-between border-b border-[#edf2ef] bg-white/90 px-5 py-4">
          <b className="text-xl font-extrabold tracking-tight">{club.name}</b>
          <span className="text-xs font-bold uppercase tracking-wider opacity-70">{club.venueName}</span>
        </header>

        <main className="flex-1 px-5 pb-32">
          {!hold ? (
            <>
              <h1 className="mt-6 mb-4 text-3xl font-extrabold tracking-tight">Reserva tu cancha</h1>
              <p className="mb-3 flex justify-between text-sm">
                <b className="font-extrabold">Elige el día</b>
                <span className="text-[#6b7a72]">Hora del club</span>
              </p>
              <div className="grid grid-cols-7 gap-1.5">
                {days.map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    aria-pressed={day === d.date}
                    onClick={() => { setDay(d.date); setPicked(null); }}
                    className={`grid min-h-16 place-items-center rounded-xl border py-2 ${
                      day === d.date ? "border-transparent bg-[var(--brand)] text-white" : "border-[#e6ece8] bg-white"
                    }`}
                  >
                    <small className="text-xs capitalize">{d.weekday}</small>
                    <b className="text-lg font-extrabold">{d.day}</b>
                  </button>
                ))}
              </div>

              <div className="mt-4 grid gap-1 rounded-2xl bg-[#eef2ef] p-1" style={{ gridTemplateColumns: `repeat(${club.durations.length}, 1fr)` }}>
                {club.durations.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={duration === m}
                    onClick={() => { setDuration(m); setPicked(null); }}
                    className={`min-h-11 rounded-xl font-bold ${duration === m ? "bg-white text-[var(--brand)] shadow" : ""}`}
                  >
                    {m} min
                  </button>
                ))}
              </div>

              <h2 className="mt-6 mb-3 font-extrabold">¿A qué hora quieres jugar?</h2>
              {error && <p role="alert" className="mb-3 rounded-xl bg-[#fff3d6] p-3 text-sm text-[#7a5200]">{error}</p>}
              {slots === null || (pending && !picked) ? (
                <p className="text-sm text-[#6b7a72]">Buscando horarios…</p>
              ) : slots.length === 0 ? (
                <p className="text-sm text-[#6b7a72]">No hay horarios este día.</p>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {slots.map((s) => {
                    const full = s.freeCourts === 0 || s.priceCents == null;
                    const on = picked?.startsAt === s.startsAt;
                    return (
                      <button
                        key={s.startsAt}
                        type="button"
                        disabled={full}
                        aria-pressed={on}
                        onClick={() => pick(s)}
                        className={`min-h-11 rounded-xl border font-bold ${
                          on ? "border-transparent bg-[var(--brand)] text-white"
                            : full ? "cursor-not-allowed bg-[#f6f8f7] text-[#a8b4ad] line-through"
                            : "border-[#e3eae6] bg-white"
                        }`}
                      >
                        {timeIn(s.startsAt, tz)}
                      </button>
                    );
                  })}
                </div>
              )}
              {picked && (
                <p className="mt-4 rounded-xl border border-[#d7ebe0] bg-white p-3 text-sm">
                  De {timeIn(picked.startsAt, tz)} a {endTime(picked.startsAt, duration, tz)}. Al continuar te
                  asignamos la primera cancha libre y te la guardamos mientras llenas tus datos.
                </p>
              )}
            </>
          ) : (
            <form id="datos" onSubmit={submit}>
              <div className="mt-6 flex items-center justify-between rounded-xl bg-[#ecf6f0] p-3">
                <span className="text-sm">
                  <b>Cancha {hold.courtLabel}</b> · {timeIn(picked!.startsAt, tz)}–{endTime(picked!.startsAt, duration, tz)}
                </span>
                <span className="font-mono text-lg font-extrabold" aria-live="polite" aria-label={`Te guardamos la cancha ${mm} minutos ${ss} segundos`}>
                  {mm}:{ss}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#6b7a72]">Te guardamos la cancha mientras corre el contador.</p>
              {notice && <p className="mt-3 rounded-xl bg-[#e3f5ec] p-3 text-sm">{notice}</p>}

              <h1 className="mt-5 mb-4 text-2xl font-extrabold tracking-tight">Tus datos</h1>
              <label className="mb-3 block">
                <span className="mb-1 block text-sm font-bold">Nombre</span>
                <input required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-[#cfdad3] bg-white p-3 text-base focus:border-[var(--brand)] focus:outline-none" />
              </label>
              <label className="mb-3 block">
                <span className="mb-1 block text-sm font-bold">Celular (WhatsApp)</span>
                <input required inputMode="tel" autoComplete="tel" placeholder="999 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-[#cfdad3] bg-white p-3 text-base focus:border-[var(--brand)] focus:outline-none" />
              </label>

              <ul className="my-4 rounded-2xl border border-[#e6ece8] bg-white px-4 text-sm">
                <li className="flex justify-between py-2.5"><span>Renta de cancha</span><b>{money(hold.priceCents)}</b></li>
                {deposit != null && deposit > 0 && (
                  <li className="flex justify-between border-t border-[#e1e8e4] py-2.5"><span>Anticipo para apartar</span><b>{money(deposit)}</b></li>
                )}
                {deposit != null && deposit > 0 && (
                  <li className="flex justify-between border-t border-[#e1e8e4] py-2.5"><span>Saldo en el club</span><b>{money(hold.priceCents - deposit)}</b></li>
                )}
              </ul>

              <label className="flex gap-3 text-sm">
                <input type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[var(--brand)]" />
                <span>{club.cancellationPolicy ?? "Acepto las condiciones del club para reservar y cancelar."}</span>
              </label>
              {error && <p role="alert" className="mt-3 rounded-xl bg-[#fff3d6] p-3 text-sm text-[#7a5200]">{error}</p>}
              <button type="button" onClick={cancelHold} className="mt-4 min-h-11 text-sm font-bold underline">
                Elegir otra hora
              </button>
            </form>
          )}
        </main>

        <footer className="fixed inset-x-0 bottom-0 border-t border-[#edf2ef] bg-white/90 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-5 py-4">
            <div>
              <b className="text-2xl font-extrabold">{price != null ? money(hold ? deposit ?? price : price) : "—"}</b>
              <small className="ml-1 text-xs font-bold opacity-75">{hold ? "hoy" : "MXN"}</small>
              <div className="text-xs opacity-75">
                {hold ? "Anticipo para apartar" : deposit ? `Anticipo ${money(deposit)}` : " "}
              </div>
            </div>
            {hold ? (
              <button form="datos" type="submit" disabled={pending} className="min-h-12 rounded-xl bg-[var(--brand)] px-6 font-extrabold text-white disabled:opacity-40">
                {pending ? "Apartando…" : "Apartar cancha"}
              </button>
            ) : (
              <button type="button" onClick={continueToDetails} disabled={!picked || pending} className="min-h-12 rounded-xl bg-[var(--brand)] px-6 font-extrabold text-white disabled:opacity-40">
                {pending && picked ? "Guardando…" : "Continuar →"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
