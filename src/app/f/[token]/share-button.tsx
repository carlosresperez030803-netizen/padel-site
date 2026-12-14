"use client";

// Compartir el folio desde el teléfono del jugador (P11).
export function ShareButton({ text }: { text: string }) {
  function share() {
    const url = window.location.href;
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener,noreferrer");
  }
  return (
    <button type="button" onClick={share}
      className="d-wa">
      Compartir por WhatsApp
    </button>
  );
}
