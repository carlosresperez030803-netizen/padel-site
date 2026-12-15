import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

// Cliente del servidor de la app para las acciones del jugador (apartar, inscribirse, registrar pareja).
// Esas funciones ya no se pueden llamar con la llave pública: pasan por aquí, después del límite
// de peticiones. La llave secreta vive solo en el servidor (nunca en NEXT_PUBLIC_*).
export function createServiceClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("Falta SUPABASE_SECRET_KEY en el servidor.");
  return createSupabaseClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
