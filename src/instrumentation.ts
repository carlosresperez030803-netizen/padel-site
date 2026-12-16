import type { Instrumentation } from "next";

// Errores del servidor que Next captura (render, acciones, rutas) → registro y aviso.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("@/lib/alerts");
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  await reportError({ source: `${context.routerKind} ${context.routeType} ${context.routePath}`, message, path: request.path, digest });
};
