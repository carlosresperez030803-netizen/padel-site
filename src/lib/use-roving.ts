"use client";

import { useEffect, useRef } from "react";

// Grupos de botones navegables con flechas (patrón «roving tabindex»): todo el grupo es una sola
// parada de Tab y dentro se mueve con ← → ↑ ↓, Inicio y Fin. Entiende rejillas: ↑ ↓ saltan a la
// fila visual de arriba o de abajo. Con `activate`, mover también elige (días, duración, pestañas);
// sin él, Enter o Espacio eligen (horas, canchas), como cualquier botón.

// `spatial`: ← → también buscan al vecino visual (agenda con columnas por cancha).
type Options = { activate?: boolean; selector?: string; spatial?: boolean };

export function useRoving<T extends HTMLElement>({ activate = false, selector = "button", spatial = false }: Options = {}) {
  const ref = useRef<T>(null);

  // Una sola parada de Tab: el elegido, o el primero disponible. Se repasa en cada render.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>(selector)];
    const usable = items.filter((e) => !(e as HTMLButtonElement).disabled);
    const focused = usable.find((e) => e === document.activeElement);
    const chosen = focused ?? usable.find((e) => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-selected") === "true" || e.getAttribute("aria-checked") === "true") ?? usable[0];
    for (const e of items) e.tabIndex = e === chosen ? 0 : -1;
  });

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const items = [...root!.querySelectorAll<HTMLElement>(selector)].filter((e) => !(e as HTMLButtonElement).disabled);
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      let next = -1;
      const rect = (e: HTMLElement) => e.getBoundingClientRect();
      const near = (axis: "x" | "y", dir: 1 | -1) => {
        // El elemento más cercano en la siguiente fila (o columna) visual, y dentro de ella el más alineado.
        const me = rect(items[i]);
        const main = (r: DOMRect) => (axis === "y" ? r.top : r.left);
        const cross = (r: DOMRect) => (axis === "y" ? r.left + r.width / 2 : r.top + r.height / 2);
        let best = -1, bestMain = Infinity, bestCross = Infinity;
        items.forEach((e, j) => {
          const r = rect(e);
          const d = (main(r) - main(me)) * dir;
          if (d <= 4) return;
          const c = Math.abs(cross(r) - cross(me));
          if (d < bestMain - 4 || (Math.abs(d - bestMain) <= 4 && c < bestCross)) { best = j; bestMain = d; bestCross = c; }
        });
        return best;
      };
      switch (ev.key) {
        case "ArrowRight": next = spatial ? near("x", 1) : Math.min(items.length - 1, i + 1); break;
        case "ArrowLeft": next = spatial ? near("x", -1) : Math.max(0, i - 1); break;
        case "ArrowDown": next = near("y", 1); if (next < 0 && !spatial) next = Math.min(items.length - 1, i + 1); break;
        case "ArrowUp": next = near("y", -1); if (next < 0 && !spatial) next = Math.max(0, i - 1); break;
        case "Home": next = 0; break;
        case "End": next = items.length - 1; break;
        default: return;
      }
      ev.preventDefault();
      if (next < 0 || next === i) return;
      for (const e of items) e.tabIndex = -1;
      items[next].tabIndex = 0;
      items[next].focus();
      items[next].scrollIntoView({ block: "nearest", inline: "nearest" });
      if (activate) items[next].click();
    }
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
    // Sin dependencias: el grupo puede montarse después (los horarios cargan tarde).
  });

  return ref;
}
