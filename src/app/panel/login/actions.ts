"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { allow, RATE_MESSAGE } from "@/lib/rate-limit";

export async function signIn(_prev: { error?: string; ok?: boolean } | null, formData: FormData): Promise<{ error?: string; ok?: boolean }> {
  const p = z
    // En celular el teclado agrega mayúscula inicial o un espacio al pegar: no debe impedir la entrada.
    .object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().trim().min(8).max(200) })
    .safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!p.success) return { error: "Revisa tu correo y contraseña." };
  if (!(await allow("login"))) return { error: RATE_MESSAGE };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(p.data);
  // Mensaje genérico: no revela si el correo existe.
  if (error) return { error: "Correo o contraseña incorrectos." };
  // El navegador entra al panel con una petición nueva: así nunca se mezcla con una sesión anterior.
  return { ok: true };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/panel/login");
}
