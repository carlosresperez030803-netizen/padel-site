"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, null);
  return (
    <form action={action} className="grid gap-3">
      <label className="grid gap-1 text-sm font-bold">
        Correo
        <input name="email" type="email" required autoComplete="username"
          className="p-in font-normal" />
      </label>
      <label className="grid gap-1 text-sm font-bold">
        Contraseña
        <input name="password" type="password" required minLength={8} autoComplete="current-password"
          className="p-in font-normal" />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-[#4a2b1d] p-3 text-sm text-[#ffc6a8]">{state.error}</p>}
      <button disabled={pending} className="p-cta mt-2">
        {pending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
