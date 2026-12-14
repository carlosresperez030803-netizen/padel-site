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
          className="rounded-xl border border-[#cfdad3] bg-white p-3 text-base font-normal" />
      </label>
      <label className="grid gap-1 text-sm font-bold">
        Contraseña
        <input name="password" type="password" required minLength={8} autoComplete="current-password"
          className="rounded-xl border border-[#cfdad3] bg-white p-3 text-base font-normal" />
      </label>
      {state?.error && <p role="alert" className="rounded-xl bg-[#fff3d6] p-3 text-sm text-[#7a5200]">{state.error}</p>}
      <button disabled={pending} className="mt-2 min-h-12 rounded-xl bg-[#0d6b48] font-extrabold text-white disabled:opacity-40">
        {pending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
