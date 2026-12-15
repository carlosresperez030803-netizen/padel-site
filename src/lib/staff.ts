import "server-only";
import { cookies } from "next/headers";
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
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/panel/login");

  const { data: memberships } = await supabase
    .from("club_members")
    .select("role, clubs(id, slug, name, timezone, primary_color, plan)")
    .eq("user_id", auth.user.id)
    .order("created_at");
  if (!memberships?.length) redirect("/panel/login?e=sin-club");

  // El club que se quiere administrar viene de «Soy organizador» en su página.
  // Si la sesión abierta es de otro club, se pide la cuenta correcta.
  const wanted = (await cookies()).get("panel_club")?.value;
  const membership = wanted ? memberships.find((m) => m.clubs?.slug === wanted) : memberships[0];
  if (!membership?.clubs) redirect("/panel/login?e=otro-club");

  return {
    userId: auth.user.id,
    email: auth.user.email ?? null,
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
