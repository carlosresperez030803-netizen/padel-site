import Link from "next/link";
import { Ball } from "@/components/ball";
import { Court as CourtArt } from "@/components/club-hero";

// Página raíz del proveedor. Cada club tiene su propio enlace: /<club>.
export default function Home() {
  return (
    <div className="directa min-h-dvh" style={{ "--brand": "#0d6b48" } as React.CSSProperties}>
      <header className="d-hero flex min-h-dvh flex-col !pb-16">
        <CourtArt />
        <div className="d-hero-in w-full">
          <div className="d-hero-top">
            <div className="d-logo"><Ball color="#fff" line="#0d6b48" /><b>Reservas de pádel</b></div>
            <Link href="/panel" className="d-org" prefetch={false}>Soy organizador</Link>
          </div>
          <h1 className="d-hero-h">Tu cancha, sin llamadas</h1>
          <p className="d-hero-p">Para reservar, abre el enlace que te compartió tu club. Ahí ves los horarios libres y apartas en un minuto.</p>
        </div>
      </header>
    </div>
  );
}
