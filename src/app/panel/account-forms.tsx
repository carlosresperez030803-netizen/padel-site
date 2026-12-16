"use client";

import Link from "next/link";
import { useActionState } from "react";
import { changeMyPassword, requestPasswordReset, resetStaffPassword, setNewPassword, type AccountState } from "./account-actions";

function Status({ state }: { state: AccountState }) {
  if (!state) return null;
  return <p role="status" className={state.ok ? "p-acc-ok" : "p-acc-err"}>{state.message}</p>;
}

export function ChangePasswordForm({ email }: { email: string }) {
  const [state, run, pending] = useActionState(changeMyPassword, null);
  return (
    <form action={run} className="grid gap-3" key={state?.ok ? "done" : "form"}>
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <label className="p-field"><span>Contraseña actual</span><input name="current" type="password" required autoComplete="current-password" className="p-in" /></label>
      <div className="p-cfg-2">
        <label className="p-field"><span>Nueva contraseña</span><input name="next" type="password" required minLength={10} autoComplete="new-password" className="p-in" /><small>Mínimo 10 caracteres.</small></label>
        <label className="p-field"><span>Repite la nueva</span><input name="confirm" type="password" required minLength={10} autoComplete="new-password" className="p-in" /></label>
      </div>
      <div className="p-cfg-save"><Status state={state} /><button disabled={pending} className="p-cta">{pending ? "Cambiando…" : "Cambiar contraseña"}</button></div>
    </form>
  );
}

export function ResetStaffButton({ userId, email }: { userId: string; email: string }) {
  const [state, run, pending] = useActionState(resetStaffPassword, null);
  return (
    <li className="p-acc-member">
      <span><b>{email}</b><small>Recepción</small></span>
      {state?.ok && state.password ? (
        <span className="p-acc-pw"><code>{state.password}</code><small>{state.message}</small></span>
      ) : (
        <form action={run} onSubmit={(e) => { if (!confirm(`¿Restablecer la contraseña de ${email}? La actual dejará de funcionar.`)) e.preventDefault(); }}>
          <input type="hidden" name="userId" value={userId} />
          <button disabled={pending} className="mp">{pending ? "Restableciendo…" : "Restablecer contraseña"}</button>
          {state && !state.ok && <small className="p-acc-err">{state.message}</small>}
        </form>
      )}
    </li>
  );
}

export function ForgotForm() {
  const [state, run, pending] = useActionState(requestPasswordReset, null);
  if (state?.ok) return <p role="status" className="p-acc-ok">{state.message}</p>;
  return (
    <form action={run} className="grid gap-3">
      <label className="grid gap-1 text-sm font-bold">Correo<input name="email" type="email" required autoComplete="username" className="p-in font-normal" /></label>
      <Status state={state} />
      <button disabled={pending} className="p-cta mt-2">{pending ? "Enviando…" : "Enviarme el enlace"}</button>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, run, pending] = useActionState(setNewPassword, null);
  if (state?.ok) return (
    <div className="grid gap-3"><p role="status" className="p-acc-ok">{state.message}</p><Link href="/panel" className="p-cta text-center">Ir al panel</Link></div>
  );
  return (
    <form action={run} className="grid gap-3">
      <label className="grid gap-1 text-sm font-bold">Nueva contraseña<input name="next" type="password" required minLength={10} autoComplete="new-password" className="p-in font-normal" /></label>
      <label className="grid gap-1 text-sm font-bold">Repítela<input name="confirm" type="password" required minLength={10} autoComplete="new-password" className="p-in font-normal" /></label>
      <Status state={state} />
      <button disabled={pending} className="p-cta mt-2">{pending ? "Guardando…" : "Guardar contraseña"}</button>
    </form>
  );
}
