import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/service";

// Límites por visitante. Generosos para una persona real, cortos para un bot.
export const LIMITS = {
  hold: { max: 20, windowSeconds: 10 * 60 },
  submit: { max: 6, windowSeconds: 10 * 60 },
  enroll: { max: 6, windowSeconds: 60 * 60 },
  pair: { max: 4, windowSeconds: 60 * 60 },
  reset: { max: 3, windowSeconds: 60 * 60 },
  fixed: { max: 4, windowSeconds: 60 * 60 },
  player: { max: 8, windowSeconds: 15 * 60 },
  promo: { max: 12, windowSeconds: 10 * 60 },
  move: { max: 6, windowSeconds: 60 * 60 },
  password: { max: 8, windowSeconds: 15 * 60 },
  // Inicio de sesión del panel: Supabase ve la IP del servidor, así que el límite por persona va aquí.
  login: { max: 10, windowSeconds: 15 * 60 },
  release: { max: 6, windowSeconds: 15 * 60 },
} as const;

export const RATE_MESSAGE = "Hiciste muchos intentos seguidos. Espera unos minutos y vuelve a intentar.";

/** Cuenta una petición del visitante. Devuelve false si ya pasó su límite. La IP se guarda solo como hash. */
export async function allow(action: keyof typeof LIMITS): Promise<boolean> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
  const key = `${action}:${createHash("sha256").update(ip).digest("hex").slice(0, 32)}`;
  const { max, windowSeconds } = LIMITS[action];
  const { data, error } = await createServiceClient().rpc("take_rate", { p_key: key, p_max: max, p_window_seconds: windowSeconds });
  // Si el contador falla, no se bloquea a nadie: la reserva sigue protegida por la base de datos.
  return error ? true : data === true;
}
