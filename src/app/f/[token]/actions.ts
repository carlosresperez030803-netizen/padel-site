"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createPublicClient } from "@/lib/supabase/public";
import { allow, RATE_MESSAGE } from "@/lib/rate-limit";

// El jugador suelta su cancha mientras siga apartada y sin pagos. La base decide si se puede.
export async function releaseHold(token: string): Promise<{ error?: string }> {
  const t = z.uuid().safeParse(token);
  if (!t.success) return { error: "Este enlace no es válido." };
  if (!(await allow("release"))) return { error: RATE_MESSAGE };
  const { error } = await createPublicClient().rpc("player_release_hold", { p_public_token: t.data });
  if (error) {
    return { error: error.message.includes("not_releasable")
      ? "Esta reserva ya tiene un pago o ya no está apartada. Escríbenos por WhatsApp para cancelarla."
      : "No pudimos liberar la cancha. Intenta de nuevo." };
  }
  revalidatePath(`/f/${t.data}`);
  return {};
}
