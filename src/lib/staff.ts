import "server-only";
import { cookies } from "next/headers";
import { siteShowsClub } from "@/lib/site-clubs";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type StaffContext = {
  userId: string;
  email: string | null;
  club: { id: string; slug: string; name: string; timezone: string; color: string; plan: "directa" | "club" | "arena" };
  role: "owner" | "reception";
};

/**
 * Personal con sesión válida y su club. Sin sesión → login.
 * La seguridad real está en RLS y en las funciones SQL; esto solo decide qué mostrar.
 */
export async function requireStaff(): Promise<StaffContext> {
  const supabase = await createClient();
  // getClaims verifica la firma del token; con llaves asimétricas no hace viaje al servidor de Auth.
  const { data: auth } = await supabase.auth.getClaims();
  const claims = auth?.claims;
  if (!claims?.sub) redirect("/panel/login");

  const { data: allMemberships } = await supabase
    .from("club_members")
    .select("role, clubs(id, slug, name, timezone, primary_color, plan)")
    .eq("user_id", claims.sub)
    .order("created_at");
  // En un sitio que muestra solo ciertos clubes, el panel tampoco abre los demás.
  const memberships = (allMemberships ?? []).filter((m) => m.clubs && siteShowsClub(m.clubs.slug));
  if (!memberships.length) redirect("/panel/login?e=sin-club");

  // El club que se quiere administrar viene de «Soy organizador» en su página.
  // Si la sesión abierta es de otro club, se pide la cuenta correcta.
  const wanted = (await cookies()).get("panel_club")?.value;
  const membership = wanted ? memberships.find((m) => m.clubs?.slug === wanted) : memberships[0];
  if (!membership?.clubs) redirect("/panel/login?e=otro-club");

  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    role: membership.role,
    club: {
      id: membership.clubs.id,
      slug: membership.clubs.slug,
      name: membership.clubs.name,
      timezone: membership.clubs.timezone,
      color: membership.clubs.primary_color ?? "#0d6b48",
      plan: membership.clubs.plan,
    },
  };
}
