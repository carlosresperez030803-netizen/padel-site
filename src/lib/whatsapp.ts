// Borradores de WhatsApp que recepción revisa y envía a mano (D-14, D-17 A, P69, P81).
// Directa nunca envía mensajes: esto solo arma el enlace wa.me con el texto.
// Cada club puede cambiar los textos en club_settings.whatsapp_templates (D-18).

export type TemplateKey = "por_vencer" | "vencido" | "desplazada" | "reabierta" | "cancelada" | "clase_recordatorio" | "clase_cancelada" | "torneo_cancelado";

export const DEFAULT_TEMPLATES: Record<TemplateKey, string> = {
  por_vencer:
    "Hola {nombre}, te escribimos de {club}. Tu apartado del {fecha} a las {hora} (folio {folio}) vence a las {vence} si no recibimos el anticipo de {anticipo}. Si ya transferiste, mándanos el comprobante por aquí.",
  vencido:
    "Hola {nombre}, te escribimos de {club}. Tu apartado del {fecha} a las {hora} (folio {folio}) venció porque no recibimos el anticipo. Si quieres jugar, dinos y revisamos si sigue libre.",
  desplazada:
    "Hola {nombre}, te escribimos de {club}. Tuvimos que cerrar la cancha por {motivo} y tu reserva del {fecha} a las {hora} (folio {folio}) quedó en espera. ¿Te acomodamos en otro horario?",
  reabierta:
    "Hola {nombre}, te escribimos de {club}. Ya reabrimos la cancha: tu reserva del {fecha} a las {hora} (folio {folio}) sigue en pie.",
  cancelada:
    "Hola {nombre}, te escribimos de {club}. Cancelamos tu reserva del {fecha} a las {hora} (folio {folio}). Motivo: {motivo}. {pago}Si quieres otro horario, dinos por aquí y te lo apartamos.",
  clase_recordatorio:
    "Hola {nombre}, te escribimos de {club}. Te recordamos tu clase de {clase} el {fecha} a las {hora} con {profesor}. Si no puedes venir, avísanos por aquí para darle tu lugar a alguien más.",
  clase_cancelada:
    "Hola {nombre}, te escribimos de {club}. La clase de {clase} del {fecha} a las {hora} no se va a dar. Perdón por el cambio. Si quieres, te apartamos lugar en la siguiente.",
  torneo_cancelado:
    "Hola {nombre}, te escribimos de {club}. El torneo {torneo} ({fecha}) se canceló. {pago}Gracias por inscribirse; les avisamos del próximo.",
};

export const TEMPLATE_LABEL: Record<TemplateKey, string> = {
  por_vencer: "Recordar anticipo",
  vencido: "Avisar vencimiento",
  desplazada: "Avisar cierre",
  reabierta: "Avisar reapertura",
  cancelada: "Avisar cancelación",
  clase_recordatorio: "Recordar clase",
  clase_cancelada: "Avisar clase cancelada",
  torneo_cancelado: "Avisar torneo cancelado",
};

/** Frase sobre el dinero ya pagado en una reserva cancelada (vacía si no pagó nada). */
export function paidNote(paidCents: number, money: (c: number) => string) {
  return paidCents > 0 ? `Ya tenías ${money(paidCents)} pagados: te decimos cómo te los devolvemos o los dejamos a tu favor. ` : "";
}

/** Sustituye {clave} por su valor; las claves que falten quedan vacías. */
export function fillTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
}

export function templateFor(key: TemplateKey, custom: unknown) {
  const own = custom && typeof custom === "object" ? (custom as Record<string, unknown>)[key] : undefined;
  return typeof own === "string" && own.trim() ? own : DEFAULT_TEMPLATES[key];
}

/** Enlace que abre WhatsApp con el texto escrito; el envío lo hace la persona. */
export function waLink(phoneE164: string, text: string) {
  return `https://wa.me/${phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}
