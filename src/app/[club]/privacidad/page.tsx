import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createPublicClient } from "@/lib/supabase/public";

export const metadata: Metadata = { title: "Aviso de privacidad" };

// Aviso de privacidad integral (LFPDPPP, publicada el 20 de marzo de 2025, art. 15).
// El responsable es el club; el texto se arma con sus datos de Configuración (D-18).
// Revisión legal pendiente antes de lanzar: es un punto de partida, no asesoría legal.

export default function PrivacyPage({ params }: PageProps<"/[club]/privacidad">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-neutral-500">Cargando…</p>}>
      <Privacy params={params} />
    </Suspense>
  );
}

async function Privacy({ params }: { params: PageProps<"/[club]/privacidad">["params"] }) {
  const { club: slug } = await params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) notFound();
  const { data } = await createPublicClient().rpc("club_privacy", { p_slug: slug });
  const c = data?.[0];
  if (!c) notFound();
  const who = c.legal_name ? `${c.legal_name} («${c.name}»)` : c.name;
  const where = [c.address, c.city].filter(Boolean).join(", ");
  const wa = c.whatsapp_phone?.replace(/^\+52/, "");
  const contact = c.privacy_email
    ? <>escríbenos al correo <a href={`mailto:${c.privacy_email}`}>{c.privacy_email}</a></>
    : wa ? <>escríbenos por WhatsApp al {wa}</> : <>acude a la recepción del club</>;
  const full = c.plan !== "directa";

  return (
    <main className="legal">
      <Link href={`/${slug}`} className="legal-back">‹ Volver a reservar</Link>
      <h1>Aviso de privacidad</h1>
      <p className="legal-lead">{c.name} cuida los datos que nos das al reservar. Aquí te explicamos qué datos usamos, para qué y cómo puedes pedir que los corrijamos o borremos.</p>

      <h2>Quién es responsable de tus datos</h2>
      <p>{who}{where ? `, con domicilio en ${where}` : ""}, es responsable del tratamiento de tus datos personales. Para cualquier tema de privacidad, {contact}.</p>

      <h2>Qué datos usamos</h2>
      <ul>
        <li>Tu nombre y tu número de WhatsApp.</li>
        <li>Los datos de tus reservas{full ? ", clases, turnos fijos e inscripciones a torneos (incluido el nombre de tu pareja)" : ""}: fecha, hora, cancha, importes y pagos registrados.</li>
        <li>El comprobante de pago que nos envías por WhatsApp, si eliges esa forma de pago.</li>
      </ul>
      <p>No pedimos datos sensibles ni datos bancarios. No guardamos números de tarjeta.</p>

      <h2>Para qué los usamos</h2>
      <p>Solo para lo necesario para darte el servicio:</p>
      <ul>
        <li>Apartar y confirmar tu cancha{full ? ", clase, turno fijo o lugar en un torneo" : ""}.</li>
        <li>Registrar tus pagos y darte tu comprobante.</li>
        <li>Escribirte por WhatsApp sobre tu reserva: confirmaciones, cambios, recordatorios o cancelaciones.</li>
        {full && <li>Mostrar en la página del club los nombres de las parejas en el cuadro de un torneo en el que te inscribiste.</li>}
        <li>Cumplir obligaciones contables y fiscales del club.</li>
      </ul>
      <p>No usamos tus datos para publicidad ni para fines distintos a los anteriores. Si algún día quisiéramos hacerlo, te lo pediríamos antes y podrías decir que no.</p>

      <h2>Con quién se comparten</h2>
      <p>No vendemos ni compartimos tus datos con otras empresas. Los guardan, por cuenta del club, los proveedores de tecnología que hacen funcionar este sistema de reservas (alojamiento de la página y base de datos), que solo pueden usarlos para prestar ese servicio y con medidas de seguridad. Solo los entregaríamos a una autoridad si la ley lo exige.</p>

      <h2>Cómo ejercer tus derechos</h2>
      <p>Puedes pedir acceder a tus datos, corregirlos, cancelarlos u oponerte a su uso (derechos ARCO), y también retirar tu consentimiento. Para hacerlo, {contact} con:</p>
      <ul>
        <li>Tu nombre y el número de WhatsApp con el que reservaste.</li>
        <li>Qué quieres que hagamos con tus datos.</li>
        <li>Si lo tienes, el folio de alguna de tus reservas, para ubicarte más rápido.</li>
      </ul>
      <p>Te respondemos en un plazo máximo de 20 días hábiles. Si retiras tu consentimiento o pides cancelar tus datos, ya no podremos tomar reservas a tu nombre. Los registros de pagos se conservan el tiempo que exige la ley fiscal.</p>

      <h2>Cookies</h2>
      <p>La página usa solo cookies necesarias: una para mantener abierta la sesión del personal del club{full ? " y otra para recordar tu acceso a «Mis reservas» en este teléfono durante 30 días" : ""}. No usamos cookies de publicidad ni de rastreo. Para evitar abusos, el sistema cuenta cuántas solicitudes llegan desde una misma conexión, guardando la dirección de forma cifrada e irreversible.</p>

      <h2>Cuánto tiempo los guardamos</h2>
      <p>Mientras sean necesarios para las finalidades de este aviso y para las obligaciones legales del club. Después se eliminan.</p>

      <h2>Si no estás de acuerdo con nuestra respuesta</h2>
      <p>Puedes acudir a la Secretaría Anticorrupción y Buen Gobierno, autoridad encargada de la protección de datos personales en posesión de particulares.</p>
      <h2>Cambios a este aviso</h2>
      <p>Si cambiamos este aviso, lo publicaremos en esta misma página con su nueva fecha.</p>
      <p className="legal-date">Última actualización: 18 de diciembre de 2026.</p>
    </main>
  );
}
