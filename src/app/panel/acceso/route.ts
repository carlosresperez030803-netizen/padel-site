import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Enlace del correo de recuperación: abre la sesión y sigue a la página indicada.
// - token_hash: funciona en cualquier navegador (el correo se abre muchas veces en otra app o pestaña privada).
// - code: el flujo anterior, solo sirve en el mismo navegador donde se pidió el correo.
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const next = sp.get("next");
  const target = next && /^\/panel(\/[a-z-]*)?$/.test(next) ? next : "/panel";
  const supabase = await createClient();

  const tokenHash = sp.get("token_hash");
  if (tokenHash && sp.get("type") === "recovery") {
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(target, request.url));
  }
  const code = sp.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(target, request.url));
  }
  return NextResponse.redirect(new URL("/panel/recuperar?e=enlace", request.url));
}
