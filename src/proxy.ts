import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export const PANEL_CLUB_COOKIE = "panel_club";

export async function proxy(request: NextRequest) {
  const response = await updateSession(request);

  // «Soy organizador» llega con ?club=slug: se recuerda qué club se quiere administrar
  // y se quita el parámetro de la dirección. Solo decide qué panel mostrar; RLS decide qué se ve.
  const slug = request.nextUrl.searchParams.get("club");
  if (request.nextUrl.pathname.startsWith("/panel") && slug !== null) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("club");
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    if (/^[a-z0-9-]{1,60}$/.test(slug)) {
      redirect.cookies.set(PANEL_CLUB_COOKIE, slug, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 180 });
    }
    return redirect;
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
