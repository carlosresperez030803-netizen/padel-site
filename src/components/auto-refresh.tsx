"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// El folio se actualiza solo cuando recepción registra el pago (P46). Sin mensajes automáticos.
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
