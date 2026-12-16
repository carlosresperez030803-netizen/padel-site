import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Enlace del correo de recuperación: cambia el código por una sesión y sigue a la página indicada.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = request.nextUrl.searchParams.get("next");
  const target = next && /^\/panel(\/[a-z-]*)?$/.test(next) ? next : "/panel";
  if (code) {
    const { error } = await (await createClient()).auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(target, request.url));
  }
  return NextResponse.redirect(new URL("/panel/recuperar?e=enlace", request.url));
}
