"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { requireStaff } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { allow, RATE_MESSAGE } from "@/lib/rate-limit";

export type AccountState = { ok: boolean; message: string; password?: string } | null;
const bad = (message: string): AccountState => ({ ok: false, message });
const newPassword = z.string().min(10, "La nueva contraseña necesita al menos 10 caracteres.").max(72);

/** Cualquier persona del personal cambia su propia contraseña. Pide la actual para confirmar que es ella. */
export async function changeMyPassword(_: AccountState, f: FormData): Promise<AccountState> {
  const staff = await requireStaff();
  if (!(await allow("password"))) return bad(RATE_MESSAGE);
  const p = z.object({ current: z.string().min(1).max(200), next: newPassword, confirm: z.string() })
    .safeParse({ current: f.get("current"), next: f.get("next"), confirm: f.get("confirm") });
  if (!p.success) return bad(p.error.issues[0]?.message ?? "Revisa los datos.");
  if (p.data.next !== p.data.confirm) return bad("La nueva contraseña no coincide en los dos campos.");
  if (!staff.email) return bad("Tu cuenta no tiene correo.");

  // Comprobación aparte, sin tocar la sesión abierta.
  const probe = createSupabaseClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const check = await probe.auth.signInWithPassword({ email: staff.email, password: p.data.current });
  if (check.error) return bad("La contraseña actual no es correcta.");
  await probe.auth.signOut({ scope: "local" });

  const { error } = await (await createClient()).auth.updateUser({ password: p.data.next });
  if (error) return bad(error.code === "same_password" ? "Usa una contraseña distinta a la actual." : "No se pudo cambiar. Intenta con otra contraseña.");
  return { ok: true, message: "Listo, tu contraseña cambió." };
}

/** El propietario restablece la contraseña de recepción de su club y la ve una sola vez. */
export async function resetStaffPassword(_: AccountState, f: FormData): Promise<AccountState> {
  const staff = await requireStaff();
  if (staff.role !== "owner") return bad("Solo el propietario puede hacer esto.");
  const userId = z.string().uuid().safeParse(f.get("userId"));
  if (!userId.success) return bad("No encontramos a esa persona.");

  // La membresía se lee con la sesión del propietario: RLS garantiza que sea de su club.
  const { data: member } = await (await createClient())
    .from("club_members").select("role").eq("club_id", staff.club.id).eq("user_id", userId.data).maybeSingle();
  if (!member || member.role !== "reception") return bad("Solo puedes restablecer cuentas de recepción de tu club.");

  const password = randomBytes(9).toString("base64url");
  const { error } = await createServiceClient().auth.admin.updateUserById(userId.data, { password });
  if (error) return bad("No se pudo restablecer. Intenta de nuevo.");
  return { ok: true, message: "Nueva contraseña. Cópiala y entrégala en persona; no se vuelve a mostrar.", password };
}

/** Correo para elegir una contraseña nueva. Siempre responde lo mismo: no revela si el correo existe. */
export async function requestPasswordReset(_: AccountState, f: FormData): Promise<AccountState> {
  if (!(await allow("reset"))) return bad(RATE_MESSAGE);
  const email = z.string().trim().email().max(200).safeParse(f.get("email"));
  if (!email.success) return bad("Escribe tu correo.");
  // El enlace del correo apunta al dominio de la app, nunca al que diga el encabezado de la petición.
  const origin = await siteOrigin();
  await (await createClient()).auth.resetPasswordForEmail(email.data, { redirectTo: `${origin}/panel/acceso?next=/panel/nueva-contrasena` });
  return { ok: true, message: "Si ese correo tiene cuenta, te llegará un enlace en unos minutos. Revisa también spam." };
}

async function siteOrigin() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const h = await headers();
  return `http://${h.get("host") ?? "localhost:3000"}`;
}

/** Desde el enlace del correo: la sesión ya está abierta y se elige la contraseña nueva. */
export async function setNewPassword(_: AccountState, f: FormData): Promise<AccountState> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return bad("El enlace venció. Pide otro desde «¿Olvidaste tu contraseña?».");
  const p = z.object({ next: newPassword, confirm: z.string() }).safeParse({ next: f.get("next"), confirm: f.get("confirm") });
  if (!p.success) return bad(p.error.issues[0]?.message ?? "Revisa los datos.");
  if (p.data.next !== p.data.confirm) return bad("La contraseña no coincide en los dos campos.");
  const { error } = await supabase.auth.updateUser({ password: p.data.next });
  if (error) return bad(error.code === "same_password" ? "Usa una contraseña distinta a la anterior." : "No se pudo guardar. Intenta con otra contraseña.");
  return { ok: true, message: "Listo. Ya puedes usar tu nueva contraseña." };
}
