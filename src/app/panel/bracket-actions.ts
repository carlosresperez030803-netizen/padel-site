"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";
import { normalizeMxPhone } from "@/lib/format";

// Cuadro del torneo (P55). Las funciones SQL verifican que la categoría y el partido sean del club.

const ERR: Record<string, string> = {
  not_enough_pairs: "Se necesitan al menos 2 parejas.",
  bracket_started: "El cuadro ya tiene resultados; ya no se puede rehacer.",
  next_match_played: "El partido siguiente ya tiene resultado. Bórralo primero para corregir este.",
  match_not_ready: "Todavía falta saber una de las parejas.",
  invalid_winner: "Elige una de las dos parejas.",
  feature_not_in_plan: "El cuadro de torneo es del plan Arena.",
};
const msg = (e: { message?: string } | null) => (e?.message && ERR[e.message]) || "No se pudo guardar. Intenta de nuevo.";

export async function generateBracket(input: { categoryId: string }): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const p = z.object({ categoryId: z.string().uuid() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Categoría inválida." };
  const { error } = await (await createClient()).rpc("generate_bracket", { p_category_id: p.data.categoryId });
  if (error) return { ok: false, message: msg(error) };
  revalidatePath("/panel");
  return { ok: true, message: "Cuadro listo. Las inscripciones de este torneo se cerraron." };
}

export async function recordResult(input: { matchId: string; winner: string | null; score: string }): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const p = z.object({ matchId: z.string().uuid(), winner: z.string().uuid().nullable(), score: z.string().trim().max(40) }).safeParse(input);
  if (!p.success) return { ok: false, message: "Revisa el marcador (máximo 40 caracteres)." };
  const { error } = await (await createClient()).rpc("record_match_result", {
    p_match_id: p.data.matchId, p_winner_id: p.data.winner as string, p_score: p.data.score,
  });
  if (error) return { ok: false, message: msg(error) };
  revalidatePath("/panel");
  return { ok: true, message: "" };
}

const PAIR_ERR: Record<string, string> = {
  category_full: "La categoría ya está llena. Sube el cupo en Configuración si quieres abrir lugar.",
  names_required: "Escribe el nombre de los dos jugadores.",
  bracket_started: "El cuadro ya tiene resultados; las parejas ya no se pueden cambiar.",
  feature_not_in_plan: "Los torneos son del plan Arena.",
};

/** Recepción inscribe una pareja que llegó por WhatsApp o al mostrador, aunque las inscripciones estén cerradas. */
export async function addPair(input: { categoryId: string; player1: string; player2: string; phone: string }): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const p = z.object({
    categoryId: z.string().uuid(), player1: z.string().trim().min(2).max(80), player2: z.string().trim().min(2).max(80), phone: z.string().max(20),
  }).safeParse(input);
  if (!p.success) return { ok: false, message: "Escribe el nombre de los dos jugadores." };
  const phone = normalizeMxPhone(p.data.phone);
  if (!phone) return { ok: false, message: "Escribe un celular de 10 dígitos." };
  const { data, error } = await (await createClient()).rpc("staff_add_pair", {
    p_category_id: p.data.categoryId, p_player1: p.data.player1, p_player2: p.data.player2, p_contact_phone: phone,
  });
  if (error || !data) return { ok: false, message: (error?.message && PAIR_ERR[error.message]) || "No se pudo inscribir. Intenta de nuevo." };
  revalidatePath("/panel");
  return { ok: true, message: `Inscrita con el código ${data}.` };
}

/** Da de baja una pareja. Si el cuadro estaba armado sin resultados, se borra para volver a armarlo. */
export async function removePair(input: { entryId: string }): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const p = z.object({ entryId: z.string().uuid() }).safeParse(input);
  if (!p.success) return { ok: false, message: "Pareja inválida." };
  const { error } = await (await createClient()).rpc("staff_remove_pair", { p_entry_id: p.data.entryId });
  if (error) return { ok: false, message: PAIR_ERR[error.message] ?? "No se pudo dar de baja. Intenta de nuevo." };
  revalidatePath("/panel");
  return { ok: true, message: "Pareja dada de baja." };
}
