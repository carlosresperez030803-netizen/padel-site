import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type StaffContext = {
  userId: string;
  email: string | null;
  club: { id: string; name: string; timezone: string; color: string; plan: "directa" | "club" | "arena" };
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

  const { data: membership } = await supabase
    .from("club_members")
    .select("role, clubs(id, name, timezone, primary_color, plan)")
    .eq("user_id", auth.user.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!membership?.clubs) redirect("/panel/login?e=sin-club");

  return {
    userId: auth.user.id,
    email: auth.user.email ?? null,
    role: membership.role,
    club: {
      id: membership.clubs.id,
      name: membership.clubs.name,
      timezone: membership.clubs.timezone,
      color: membership.clubs.primary_color ?? "#0d6b48",
      plan: membership.clubs.plan,
    },
  };
}
