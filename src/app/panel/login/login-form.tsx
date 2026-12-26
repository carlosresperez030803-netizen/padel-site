"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { signIn } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, null);
  useEffect(() => {
    // Carga completa a propósito: el panel se lee con la sesión recién abierta, sin restos de la anterior.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (state?.ok) window.location.assign("/panel");
  }, [state]);
  return (
    <form action={action} className="grid gap-3">
      <label className="grid gap-1 text-sm font-bold">
        Correo
        <input name="email" type="email" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          className="p-in font-normal" />
      </label>
      <label className="grid gap-1 text-sm font-bold">
        Contraseña
        <input name="password" type="password" required minLength={8} autoComplete="current-password" autoCapitalize="none" autoCorrect="off"
          className="p-in font-normal" />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-[#4a2b1d] p-3 text-sm text-[#ffc6a8]">{state.error}</p>}
      <button disabled={pending} className="p-cta mt-2">
        {pending || state?.ok ? "Entrando…" : "Entrar"}
      </button>
      <Link href="/panel/recuperar" className="p-acc-link">¿Olvidaste tu contraseña?</Link>
    </form>
  );
}
