"use client";

import { useLinkStatus } from "next/link";

/** Marca al instante el enlace que se tocó mientras carga la pantalla nueva (el CSS hace el resto). */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="p-pending" aria-hidden="true" /> : null;
}
