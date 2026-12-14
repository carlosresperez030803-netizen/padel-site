import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { dateIn, dateTimeIn, money, timeIn } from "@/lib/format";
import { AutoRefresh } from "./auto-refresh";
import { ShareButton } from "./share-button";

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

async function Folio({ params }: { params: PageProps<"/f/[token]">["params"] }) {
  const { token } = await params;
  if (!UUID.test(token)) notFound();

  const { data } = await createPublicClient().rpc("get_folio", { p_public_token: token });
  const b = data?.[0];
  if (!b) notFound();

  const tz = b.timezone;
  const balance = b.price_cents - b.paid_cents;
  const minutes = Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60_000);
  const depositMissing = Math.max(0, (b.deposit_cents ?? 0) - b.paid_cents);

  // Textos del anexo A. «Anticipo recibido» (pago) y «Confirmada» (reserva) son estados distintos.
  const headline: Record<string, string> = {
    reserved: "Tu cancha está apartada",
    confirmed: "Reserva confirmada",
    in_review: "Tu reserva está en revisión con el club",
    displaced: "Tu reserva fue desplazada",
    expired: "Tu apartado venció",
    cancelled: "Reserva cancelada",
    completed: "Reserva finalizada",
    no_show: "Reserva finalizada",
  };
  const paymentText: Record<string, string> = {
    pending: "Esperando anticipo",
    deposit_received: "Anticipo recibido",
    paid: "Liquidado",
    not_required: "Sin anticipo",
    to_review: "Pago por revisar",
    refunded_partial: "Reembolso parcial",
    refunded: "Reembolsado",
    credit: "Saldo a favor",
  };

  const waClub = b.whatsapp_phone
    ? `https://wa.me/${b.whatsapp_phone.replace("+", "")}?text=${encodeURIComponent(
        `Hola, envío el comprobante de mi anticipo. Folio ${b.folio}.`,
      )}`
    : null;

  return (
    <div className="min-h-dvh bg-[#fbfcfb] text-[#0f2a1e]" style={{ "--brand": b.primary_color ?? "#0d6b48" } as React.CSSProperties}>
      <AutoRefresh seconds={30} />
      <div className="mx-auto max-w-md px-5 pb-10">
        <header className="flex items-center justify-between border-b border-[#edf2ef] py-4">
          <b className="text-xl font-extrabold tracking-tight">{b.club_name}</b>
          <span className="text-xs font-bold uppercase tracking-wider opacity-70">{b.venue_name}</span>
        </header>

        <h1 className="mt-6 mb-3 text-3xl font-extrabold tracking-tight">{headline[b.status] ?? "Tu reserva"}</h1>
        <span className={`inline-block rounded-full px-3 py-1 text-sm font-extrabold ${
          b.status === "confirmed" ? "bg-[#e3f5ec] text-[#0a5a3c]" : "bg-[#fff3d6] text-[#7a5200]"
        }`}>
          {paymentText[b.payment_status] ?? b.payment_status}
        </span>

        <p className="mt-4 text-sm">Folio</p>
        <p className="text-3xl font-extrabold tracking-wider">{b.folio}</p>

        <ul className="my-4 rounded-2xl border border-[#e6ece8] bg-white px-4 text-sm [&>li+li]:border-t [&>li+li]:border-[#e1e8e4]">
          <li className="flex justify-between py-2.5"><span>Fecha</span><b>{capitalize(dateIn(b.starts_at, tz))}</b></li>
          <li className="flex justify-between py-2.5"><span>Hora</span><b>{timeIn(b.starts_at, tz)}–{timeIn(b.ends_at, tz)} · {minutes} min</b></li>
          <li className="flex justify-between py-2.5"><span>Cancha</span><b>{b.court_label}</b></li>
          <li className="flex justify-between py-2.5"><span>Total</span><b>{money(b.price_cents)}</b></li>
          {b.paid_cents > 0 && <li className="flex justify-between py-2.5"><span>Pagado</span><b>{money(b.paid_cents)}</b></li>}
          <li className="flex justify-between py-2.5"><span>Saldo</span><b>{money(balance)}</b></li>
        </ul>

        {b.status === "reserved" && depositMissing > 0 && (
          <div className="rounded-2xl border border-[#e6ece8] bg-white p-4 text-sm">
            <b>Paga {money(depositMissing)} de anticipo{b.deposit_due_at ? ` antes del ${dateTimeIn(b.deposit_due_at, tz)}` : ""}</b>
            <p className="mt-2 whitespace-pre-line">{b.transfer_instructions ?? "Paga en el mostrador del club."}</p>
            <p className="mt-2">Usa tu folio <b>{b.folio}</b> como concepto. Si no llega a tiempo, la cancha se libera.</p>
            {waClub && (
              <a href={waClub} target="_blank" rel="noopener noreferrer"
                className="mt-3 grid min-h-12 place-items-center rounded-xl bg-[var(--brand)] font-extrabold text-white">
                Enviar comprobante por WhatsApp
              </a>
            )}
          </div>
        )}
        {b.status === "in_review" && b.whatsapp_phone && (
          <p className="rounded-2xl bg-[#fff3d6] p-4 text-sm text-[#7a5200]">Contáctanos por WhatsApp al {b.whatsapp_phone}.</p>
        )}

        <ShareButton text={`Mi reserva en ${b.club_name}: ${dateIn(b.starts_at, tz)}, ${timeIn(b.starts_at, tz)}, cancha ${b.court_label}. Folio ${b.folio}.`} />
        <p className="mt-3 text-xs opacity-70">Guarda esta página: el enlace es tu comprobante y se actualiza cuando el club registra tu pago.</p>
      </div>
    </div>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
