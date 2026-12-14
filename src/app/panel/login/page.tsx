import type { Metadata } from "next";
import { Ball } from "@/components/ball";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Panel del club", robots: { index: false, follow: false } };

export default function LoginPage() {
  return (
    <div className="panel">
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
        <div className="p-logo mb-2"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        <p className="p-muted mb-6 text-sm">Entra con la cuenta que te dio el club.</p>
        <LoginForm />
      </main>
    </div>
  );
}
