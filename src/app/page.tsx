import Link from "next/link";
import { Suspense } from "react";
import { Ball } from "@/components/ball";
import { Court } from "@/components/club-hero";
import { createPublicClient } from "@/lib/supabase/public";
import { ClubFinder } from "./_home/club-finder";

// Portada general: para jugadores (buscar su club y reservar) y para organizadores (entrar al panel).
export default function Home() {
  return (
    <div className="directa home" style={{ "--brand": "#0d6b48" } as React.CSSProperties}>
      <header className="d-hero h-hero">
        <Court />
        <div className="d-hero-in">
          <div className="d-hero-top">
            <div className="d-logo"><Ball color="#fff" line="#0d6b48" /><b>Reservas de pádel</b></div>
            <Link href="/panel" className="d-org" prefetch={false}>Soy organizador</Link>
          </div>
          <div className="h-hero-grid">
            <div>
              <h1 className="d-hero-h">Tu cancha, sin llamadas</h1>
              <p className="d-hero-p">Ve los horarios libres de tu club, aparta en un minuto y recibe tu folio al instante. Pagas el anticipo por transferencia o en el mostrador.</p>
              <a href="#clubes" className="h-hero-cta">Buscar mi club</a>
            </div>
            <ExampleCard />
          </div>
        </div>
      </header>

      <main>
        <section id="clubes" className="h-sec">
          <div className="h-wrap">
            <h2 className="h-h2">Clubes con reserva en línea</h2>
            <p className="h-lead">Elige tu club para ver sus horarios de hoy y de los próximos 7 días.</p>
            <Suspense fallback={<p className="h-lead">Cargando clubes…</p>}>
              <Clubs />
            </Suspense>
          </div>
        </section>

        <section className="h-sec h-sec-alt">
          <div className="h-wrap">
            <h2 className="h-h2">Así reservas</h2>
            <ol className="h-steps">
              <li><b>Elige día y hora</b><p>Ves solo los horarios con cancha libre. Al tocar una hora te la guardamos unos minutos.</p></li>
              <li><b>Deja tu nombre y WhatsApp</b><p>Sin crear cuenta ni contraseña. Recibes un folio y un enlace que funciona como comprobante.</p></li>
              <li><b>Paga el anticipo</b><p>Por transferencia o en el mostrador. Cuando el club lo registra, tu folio cambia a «Confirmada».</p></li>
            </ol>
          </div>
        </section>

        <section className="panel h-org">
          <div className="h-wrap h-org-grid">
            <div>
              <div className="p-logo"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
              <h2 className="h-org-h">¿Administras un club?</h2>
              <p className="p-muted">Recepción ve el día completo en una pantalla y cobra con un toque. El dueño cierra el corte de caja sin hojas de cálculo.</p>
              <Link href="/panel" className="p-cta h-org-cta" prefetch={false}>Entrar como organizador</Link>
            </div>
            <ul className="h-feats">
              <li><b>Agenda por cancha</b><span>Reservas, apartados y canchas cerradas del día, hora por hora.</span></li>
              <li><b>Cobros y corte de caja</b><span>Anticipos y saldos por forma de pago; el corte cuadra solo.</span></li>
              <li><b>Lluvia y mantenimiento</b><span>Cierra una cancha y reacomoda las reservas que se mueven.</span></li>
              <li><b>Avisos por WhatsApp</b><span>Mensajes listos para apartados por vencer; recepción los envía.</span></li>
            </ul>
          </div>
        </section>
      </main>

      <footer className="h-foot">
        <div className="h-wrap"><span>Reservas de pádel</span><span>Cada club fija sus horarios, precios y políticas de cancelación.</span></div>
      </footer>
    </div>
  );
}

async function Clubs() {
  const { data } = await createPublicClient().rpc("list_public_clubs");
  return <ClubFinder clubs={(data ?? []).map((c) => ({ slug: c.slug, name: c.name, city: c.city, color: c.primary_color ?? "#0d6b48", courts: c.courts }))} />;
}

// Ilustra cómo se ve una reserva. Es un ejemplo, no disponibilidad real.
function ExampleCard() {
  const hours = [["18:00", "3 libres"], ["19:00", "Última"], ["20:00", "2 libres"], ["21:00", "4 libres"]];
  return (
    <figure className="h-demo" aria-label="Ejemplo de reserva">
      <figcaption>Ejemplo</figcaption>
      <p className="h-demo-t">Jueves 17 de dic.</p>
      <div className="h-demo-hours">
        {hours.map(([h, l], i) => (
          <span key={h} className={i === 1 ? "on" : undefined}><b>{h}</b><small>{l}</small></span>
        ))}
      </div>
      <div className="h-demo-row"><span>Cancha 02</span><b>19:00 a 20:30</b></div>
      <div className="h-demo-row"><span>Anticipo</span><b>$150</b></div>
      <div className="h-demo-folio"><span>Folio</span><b>8FKZ2M</b><i>Apartada</i></div>
    </figure>
  );
}
