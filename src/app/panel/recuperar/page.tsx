import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PanelShell } from "@/components/panel-shell";
import { ForgotForm } from "../account-forms";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false, follow: false } };

export default function ForgotPage({ searchParams }: PageProps<"/panel/recuperar">) {
  return (
    <PanelShell>
      <h1 className="p-login-h">Recupera tu contraseña</h1>
      <Suspense fallback={null}><ExpiredNote searchParams={searchParams} /></Suspense>
      <p className="p-muted mb-6 text-sm">Escribe el correo con el que entras al panel. Te mandamos un enlace para elegir una contraseña nueva. Recepción también puede pedírsela al propietario.</p>
      <ForgotForm />
      <Link href="/panel/login" className="p-acc-link">Volver a entrar</Link>
    </PanelShell>
  );
}

async function ExpiredNote({ searchParams }: { searchParams: PageProps<"/panel/recuperar">["searchParams"] }) {
  const sp = await searchParams;
  return sp.e === "enlace" ? <p className="p-note mb-4 text-sm">Ese enlace ya venció o ya se usó. Pide uno nuevo.</p> : null;
}
