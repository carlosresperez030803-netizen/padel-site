import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { Ball } from "@/components/ball";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import { LoginForm } from "./login-form";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Panel del club", robots: { index: false, follow: false } };

const PLAN = { directa: "Directa", club: "Club", arena: "Arena" } as const;

export default function LoginPage({ searchParams }: PageProps<"/panel/login">) {
  return (
    <div className="panel p-login">
      <svg className="p-login-court" viewBox="0 0 200 100" aria-hidden="true">
        <rect x="1" y="1" width="198" height="98" rx="2" />
        <line x1="30.5" y1="1" x2="30.5" y2="99" /><line x1="169.5" y1="1" x2="169.5" y2="99" />
        <line x1="30.5" y1="50" x2="169.5" y2="50" /><line className="net" x1="100" y1="-4" x2="100" y2="104" />
      </svg>
      <main className="p-login-card">
        <div className="p-logo mb-5"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        <Suspense fallback={<LoginForm />}>
          <ClubLogin searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function ClubLogin({ searchParams }: { searchParams: PageProps<"/panel/login">["searchParams"] }) {
  const sp = await searchParams;
  const slug = (await cookies()).get("panel_club")?.value;
  const { data } = slug ? await createPublicClient().rpc("get_public_club", { p_slug: slug }) : { data: null };
  const club = data?.[0];
  const otherClub = sp.e === "otro-club";
  const { data: auth } = otherClub ? await (await createClient()).auth.getUser() : { data: { user: null } };

  return (
    <>
      <h1 className="p-login-h">{club ? `Entra al panel de ${club.name}` : "Entra como organizador"}</h1>
      {club && <p className="p-loc mb-2 inline-block">Plan {PLAN[club.plan]}</p>}
      {otherClub ? (
        <div className="p-note mb-5 text-sm">
          {auth.user?.email ? <>Tienes abierta la cuenta <b>{auth.user.email}</b>, que es de otro club. </> : null}
          Entra con la cuenta {club ? <>de <b>{club.name}</b></> : "de este club"}.
          {auth.user && <form action={signOut} className="mt-2"><button className="mp">Cerrar esa sesión</button></form>}
        </div>
      ) : sp.e === "sin-club" ? (
        <p className="p-note mb-5 text-sm">Esa cuenta no está ligada a ningún club. Pide acceso al propietario.</p>
      ) : (
        <p className="p-muted mb-6 text-sm">Agenda, cobros y corte de caja del día. Usa la cuenta que te dio el club.</p>
      )}
      <LoginForm />
    </>
  );
}
