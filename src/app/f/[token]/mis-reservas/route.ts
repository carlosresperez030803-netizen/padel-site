import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { setPlayer } from "@/lib/player-session";
import { allow } from "@/lib/rate-limit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Quien tiene el enlace secreto de un folio entra a «Mis reservas» sin escribir nada.
export async function GET(req: NextRequest, ctx: RouteContext<"/f/[token]/mis-reservas">) {
  const { token } = await ctx.params;
  if (!UUID.test(token)) return new NextResponse("No encontrado", { status: 404 });
  const back = new URL(`/f/${token}`, req.nextUrl.origin);
  if (!(await allow("player"))) return NextResponse.redirect(back, 303);
  const { data } = await createServiceClient().rpc("player_from_token", { p_public_token: token });
  const p = data?.[0];
  if (!p) return NextResponse.redirect(back, 303);
  await setPlayer(p.club_slug, { clubId: p.club_id, phone: p.player_phone });
  return NextResponse.redirect(new URL(`/${p.club_slug}/mis-reservas`, req.nextUrl.origin), 303);
}
