import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Panel del club", robots: { index: false, follow: false } };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="text-3xl font-extrabold tracking-tight">Panel del club</h1>
      <p className="mt-1 mb-6 text-sm text-[#6b7a72]">Entra con la cuenta que te dio el club.</p>
      <LoginForm />
    </main>
  );
}
