import type { Metadata } from "next";
import { PanelShell } from "@/components/panel-shell";
import { NewPasswordForm } from "../account-forms";

export const metadata: Metadata = { title: "Nueva contraseña", robots: { index: false, follow: false } };

export default function NewPasswordPage() {
  return (
    <PanelShell>
      <h1 className="p-login-h">Elige tu contraseña nueva</h1>
      <p className="p-muted mb-6 text-sm">Mínimo 10 caracteres. Después entras al panel con ella.</p>
      <NewPasswordForm />
    </PanelShell>
  );
}
