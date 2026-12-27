import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClubHero, Steps } from "@/components/club-hero";
import { createPublicClient } from "@/lib/supabase/public";
import { createServiceClient } from "@/lib/supabase/service";
import { capitalizeFirst, dateTimeIn, money, timeIn } from "@/lib/format";
import { AutoRefresh } from "@/components/auto-refresh";
import { ShareButton } from "./share-button";
import { CopyRow, ReleaseHold } from "./folio-actions";

// El enlace es el comprobante: que no lo indexen buscadores.
export const metadata: Metadata = { title: "Tu folio", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function FolioPage({ params }: PageProps<"/f/[token]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-neutral-500">Cargando tu folio…</p>}>
      <Folio params={params} />
    </Suspense>
  );
}

// Textos del anexo A. «Anticipo recibido» (pago) y «Confirmada» (reserva) son estados distintos.
const HEADLINE: Record<string, string> = {
  reserved: "Tu cancha está apartada",
  confirmed: "Reserva confirmada",
  in_review: "Tu reserva está en revisión",
  displaced: "Tu reserva fue desplazada",
  expired: "Tu apartado venció",
  cancelled: "Reserva cancelada",
  completed: "Reserva finalizada",
  no_show: "Reserva finalizada",
};
const PAYMENT: Record<string, string> = {
  pending: "Esperando anticipo",
  deposit_received: "Anticipo recibido",
  paid: "Liquidado",
  not_required: "Sin anticipo",
  to_review: "Pago por revisar",
  refunded_partial: "Reembolso parcial",
  refunded: "Reembolsado",
  credit: "Saldo a favor",
};

async function Folio({ params }: { params: PageProps<"/f/[token]">["params"] }) {
  const { token } = await params;
  if (!UUID.test(token)) notFound();

  const supabase = createPublicClient();
  const [{ data }, { data: gear }, { data: owner }] = await Promise.all([
    supabase.rpc("get_folio", { p_public_token: token }),
    supabase.rpc("get_folio_equipment", { p_public_token: token }),
    // Solo Club y Arena tienen «Mis reservas»; la función no devuelve nada en Directa.
    createServiceClient().rpc("player_from_token", { p_public_token: token }),
  ]);
  const hasMyBookings = Boolean(owner?.[0]);
  const b = data?.[0];
  if (!b) notFound();
  const extras = (gear ?? []).reduce((t, g) => t + g.quantity * g.unit_price_cents, 0);

  const tz = b.timezone;
  const color = b.primary_color ?? "#0d6b48";
  const minutes = Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60_000);
  const deposit = b.deposit_cents ?? 0;
  const depositMissing = Math.max(0, deposit - b.paid_cents);
  const balance = b.price_cents - b.paid_cents;
  const day = capitalizeFirst(
    new Intl.DateTimeFormat("es-MX", { timeZone: tz, weekday: "long", day: "numeric", month: "short" })
      .format(new Date(b.starts_at)).replace(",", ""),
  ) + ".";

  const waClub = b.whatsapp_phone
    ? `https://wa.me/${b.whatsapp_phone.replace("+", "")}?text=${encodeURIComponent(`Hola, envío el comprobante de mi anticipo. Folio ${b.folio}.`)}`
    : null;
  const waCancel = b.whatsapp_phone
    ? `https://wa.me/${b.whatsapp_phone.replace("+", "")}?text=${encodeURIComponent(`Hola, necesito cancelar mi reserva. Folio ${b.folio}.`)}`
    : null;
  const live = ["reserved", "confirmed", "in_review"].includes(b.status);
  const canRelease = b.status === "reserved" && b.paid_cents === 0;

  return (
    <div className="directa min-h-dvh" style={{ "--brand": color } as React.CSSProperties}>
      <AutoRefresh seconds={30} />
      <div className="mx-auto flex min-h-dvh max-w-[460px] flex-col bg-[#fbfcfb] md:max-w-none">
        <ClubHero name={b.club_name} city={b.city} />

        <main className="d-main even flex-1 px-[18px] pb-28 md:pb-14">
          <div className="min-w-0">
  <nav className="f-nav" aria-label="Navegación del folio">
            <Link href={`/${b.club_slug}`} className="f-back">‹ Volver al club</Link>
            {hasMyBookings && <a href={`/f/${token}/mis-reservas`} className="f-back">Mis reservas</a>}
          </nav>
          <Steps current={3} />
          <h1 className="d-h2">{HEADLINE[b.status] ?? "Tu reserva"}</h1>
          {(live || b.paid_cents > 0) && <span className={`d-pill ${b.status === "confirmed" ? "ok" : ""}`}>{PAYMENT[b.payment_status] ?? b.payment_status}</span>}

          <p className="mt-3 mb-0.5 text-sm">Folio</p>
          <div className="d-folio">{b.folio}</div>

          <ul className="d-rows d-card">
            <li><span>{day}</span><b>{timeIn(b.starts_at, tz)} a {timeIn(b.ends_at, tz)}</b></li>
            <li><span>Cancha</span><b>{b.court_label}</b></li>
            <li><span>Renta {minutes} min</span><b>{money(b.price_cents - extras)}</b></li>
            {(gear ?? []).map((g) => (
              <li key={g.name}><span>{g.name} × {g.quantity}</span><b>{money(g.quantity * g.unit_price_cents)}</b></li>
            ))}
            <li><span>Total</span><b>{money(b.price_cents)} MXN</b></li>
            {live && deposit > 0 && <li><span>Anticipo</span><b>{money(deposit)}</b></li>}
            {b.paid_cents > 0 && <li><span>Pagado</span><b>{money(b.paid_cents)}</b></li>}
            {live && <li><span>Saldo en el club</span><b>{money(balance)}</b></li>}
          </ul>
          </div>

          {/* En iPad y PC, pago y acciones van en la columna derecha. */}
          <div className="min-w-0 md:pt-[86px]">

          {b.status === "reserved" && depositMissing > 0 && (
            <div className="d-card f-pay !py-3 text-sm">
              <b>Cómo pagar el anticipo</b>
              {b.bank_clabe ? (
                <ul className="f-bank">
                  {b.bank_name && <li><span>Banco</span><b>{b.bank_name}</b></li>}
                  {b.bank_holder && <li><span>A nombre de</span><b>{b.bank_holder}</b></li>}
                  <CopyRow label="CLABE" value={b.bank_clabe} shown={b.bank_clabe.replace(/(\d{4})(?=\d)/g, "$1 ")} />
                  <CopyRow label="Monto" value={(depositMissing / 100).toFixed(2)} shown={money(depositMissing)} />
                  <CopyRow label="Concepto" value={b.folio} />
                </ul>
              ) : null}
              {b.transfer_instructions && <p className="mt-2 whitespace-pre-line">{b.transfer_instructions}</p>}
              {!b.bank_clabe && !b.transfer_instructions && <p className="mt-1">Paga en el mostrador del club.</p>}
              <p className="mt-1">
                Son {money(depositMissing)}
                {b.deposit_due_at ? <> y tienes hasta el <b>{dateTimeIn(b.deposit_due_at, tz)}</b></> : null}. Usa tu folio{" "}
                <b>{b.folio}</b> como concepto; si no llega a tiempo, la cancha se libera.
              </p>
            </div>
          )}
          {b.status === "in_review" && b.whatsapp_phone && (
            <p className="d-alert">Contáctanos por WhatsApp al {b.whatsapp_phone}.</p>
          )}

          {b.status === "reserved" && waClub && (
            <a href={waClub} target="_blank" rel="noopener noreferrer" className="d-cta mb-2 grid w-full place-items-center">
              Enviar comprobante por WhatsApp
            </a>
          )}
          {["reserved", "confirmed", "in_review"].includes(b.status) && (
            <a href={`/f/${token}/calendario`} className="d-wa mb-2">Agregar a mi calendario</a>
          )}
          {hasMyBookings && (
            <a href={`/f/${token}/mis-reservas`} className="d-wa mb-2">{["reserved", "confirmed"].includes(b.status) ? "Cambiar horario o ver mis reservas" : "Ver mis reservas"}</a>
          )}
          {canRelease && <ReleaseHold token={token} />}
          {live && !canRelease && waCancel && (
            <a href={waCancel} target="_blank" rel="noopener noreferrer" className="f-quiet">¿Necesitas cancelar? Escríbenos por WhatsApp</a>
          )}
          {live && b.cancellation_policy && <p className="mt-1 mb-3 text-[13px] opacity-70">{b.cancellation_policy}</p>}
          <ShareButton text={`Mi reserva en ${b.club_name}: ${day}, ${timeIn(b.starts_at, tz)}, cancha ${b.court_label}. Folio ${b.folio}.`} />
          <p className="mt-3 text-[13px] opacity-70">Guarda esta página: el enlace es tu comprobante y se actualiza sola cuando el club registra tu pago. El evento del calendario no cambia si la reserva cambia; aquí siempre ves lo vigente.</p>
          <Link href={`/${b.club_slug}`} className="mt-4 hidden min-h-12 w-full place-items-center rounded-xl bg-[#f0f3f1] font-extrabold text-[#0f2a1e] md:grid">
            Hacer otra reserva
          </Link>
          </div>
        </main>

        <footer className="d-bar fixed inset-x-0 bottom-0 md:hidden">
          <div className="mx-auto max-w-[460px] px-[18px] pt-3.5 pb-[18px]">
            <Link href={`/${b.club_slug}`} className="grid min-h-12 w-full place-items-center rounded-xl bg-[#f0f3f1] font-extrabold text-[#0f2a1e]">
              Hacer otra reserva
            </Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
