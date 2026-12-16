"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";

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
  refresh();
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
  refresh();
  return { ok: true, message: "" };
}
