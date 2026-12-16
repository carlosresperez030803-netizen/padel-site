import "server-only";
import { createHash } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";

// Avisos de errores para quien mantiene el sistema. Nunca lanza: si avisar falla, la app sigue.
// Se quitan teléfonos, correos y llaves del mensaje antes de guardarlo o enviarlo.
// Canal: ALERT_WEBHOOK_URL (secreta). Un tema de ntfy.sh recibe texto plano; un webhook de
// Discord recibe {content}. Sin la variable, el error solo queda registrado en la base.

export function scrub(text: string) {
  return text
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[correo]")
    .replace(/\+?\d[\d\s-]{6,}\d/g, "[número]")
    .replace(/\b(sb_(secret|publishable)_|eyJ)[\w.-]+/g, "[llave]")
    .slice(0, 400);
}

export async function reportError(e: { source: string; message: string; path?: string; digest?: string }) {
  try {
    const message = scrub(e.message || "Error sin mensaje");
    const path = e.path ? scrub(e.path.split("?")[0]).slice(0, 200) : null;
    const fingerprint = createHash("sha256").update(`${e.source}|${message}`).digest("hex").slice(0, 32);
    const { data } = await createServiceClient().rpc("log_app_error", {
      p_fingerprint: fingerprint, p_source: e.source, p_path: path as string, p_message: message, p_digest: (e.digest ?? null) as string,
    });
    const url = process.env.ALERT_WEBHOOK_URL;
    if (data !== true || !url) return;
    const where = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "local";
    const text = `⚠️ Error en reservas (${where})\n${e.source}${path ? ` · ${path}` : ""}\n${message}${e.digest ? `\ndigest ${e.digest}` : ""}`;
    const discord = /discord(app)?\.com\/api\/webhooks/.test(url);
    await fetch(url, {
      method: "POST",
      headers: discord ? { "Content-Type": "application/json" } : { "Content-Type": "text/plain; charset=utf-8", Title: "Error en reservas", Priority: "high" },
      body: discord ? JSON.stringify({ content: text.slice(0, 1900) }) : text,
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Avisar es lo de menos: nunca romper la respuesta al usuario.
  }
}
