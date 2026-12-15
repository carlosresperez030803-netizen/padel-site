import { createPublicClient } from "@/lib/supabase/public";
import { buildIcs } from "@/lib/ics";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// P48 · «Agregar a mi calendario»: evento con la hora del club y el enlace al folio.
// No es un recordatorio que envíe el club: el folio sigue siendo la fuente de verdad.
export async function GET(req: Request, ctx: RouteContext<"/f/[token]/calendario">) {
  const { token } = await ctx.params;
  if (!UUID.test(token)) return new Response("No encontrado", { status: 404 });

  const { data } = await createPublicClient().rpc("get_folio", { p_public_token: token });
  const b = data?.[0];
  if (!b || !["reserved", "confirmed", "in_review"].includes(b.status)) return new Response("No encontrado", { status: 404 });

  const url = new URL(`/f/${token}`, req.url).toString();
  const ics = buildIcs({
    uid: `${b.folio}@reservas-padel`,
    start: b.starts_at,
    end: b.ends_at,
    title: `Pádel en ${b.club_name} · cancha ${b.court_label}`,
    location: [b.venue_name, b.city].filter(Boolean).join(", "),
    description: `Folio ${b.folio}. Si la reserva cambia, este evento no se actualiza: revisa tu folio en ${url}`,
    url,
  });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="reserva-${b.folio}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
