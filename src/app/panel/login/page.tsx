import type { Metadata } from "next";
import { Ball } from "@/components/ball";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Panel del club", robots: { index: false, follow: false } };

export default function LoginPage() {
  return (
    <div className="panel p-login">
      <svg className="p-login-court" viewBox="0 0 200 100" aria-hidden="true">
        <rect x="1" y="1" width="198" height="98" rx="2" />
        <line x1="30.5" y1="1" x2="30.5" y2="99" /><line x1="169.5" y1="1" x2="169.5" y2="99" />
        <line x1="30.5" y1="50" x2="169.5" y2="50" /><line className="net" x1="100" y1="-4" x2="100" y2="104" />
      </svg>
      <main className="p-login-card">
        <div className="p-logo mb-5"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        <h1 className="p-login-h">Entra como organizador</h1>
        <p className="p-muted mb-6 text-sm">Agenda, cobros y corte de caja del día. Usa la cuenta que te dio el club.</p>
        <LoginForm />
      </main>
    </div>
  );
}
