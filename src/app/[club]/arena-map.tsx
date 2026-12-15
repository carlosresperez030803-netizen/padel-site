"use client";

// Vista aérea del recinto para Arena. La disponibilidad sale de la agenda; el dibujo representa
// el inmueble y no es transmisión en vivo (regla visual de Arena). Las canchas se acomodan en el
// orden de asignación del club (01, 02, 03…). Si todas son techadas, el techo se desvanece al
// entrar y revela las canchas; con movimiento reducido no hay animación.

type MapCourt = { id: string; label: string; covered: boolean; state: "free" | "busy" | "closed" };

export function ArenaMap({ courts, selected, onPick, hourLabel }: {
  courts: MapCourt[];
  selected: string | null;
  onPick: (id: string) => void;
  hourLabel: string;
}) {
  const n = courts.length;
  const W = 520, H = 300, gap = 26;
  const cw = Math.min(104, (W - 80 - (n - 1) * gap) / n);
  const ch = cw * 2;
  const x0 = (W - (n * cw + (n - 1) * gap)) / 2;
  const y0 = (H - ch) / 2;
  const u = ch / 20; // metros
  const roof = courts.length > 0 && courts.every((c) => c.covered);
  const ax = x0 - 22, aw = n * cw + (n - 1) * gap + 44;

  return (
    <svg className="am" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Canchas del club a las ${hourLabel}`}>
      <defs>
        <linearGradient id="am-turf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "color-mix(in srgb, var(--brand) 80%, white)" }} />
          <stop offset=".55" style={{ stopColor: "var(--brand)" }} />
          <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--brand) 88%, white)" }} />
        </linearGradient>
        <radialGradient id="am-cone"><stop offset="0" stopColor="#fff8dc" stopOpacity=".5" /><stop offset=".5" stopColor="#fff2c0" stopOpacity=".12" /><stop offset="1" stopColor="#fff2c0" stopOpacity="0" /></radialGradient>
        <pattern id="am-floor" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="#191e21" /><path d="M0 .5H24M.5 0V24" stroke="#14181a" /></pattern>
        <pattern id="am-ribs" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#3b4248" /><path d="M0 5H10" stroke="#566069" strokeWidth="3" /></pattern>
        <filter id="am-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#000" floodOpacity=".55" /></filter>
        <filter id="am-glow"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <rect width={W} height={H} fill="url(#am-floor)" />
      {roof && <rect x={ax} y={y0 - 24} width={aw} height={ch + 48} rx="4" fill="#9fb4c4" opacity=".05" />}

      {courts.map((c, i) => {
        const x = x0 + i * (cw + gap);
        const mx = x + cw / 2, my = y0 + ch / 2, sv = 6.95 * u;
        const sel = selected === c.id;
        const free = c.state === "free";
        const lab = c.state === "closed" ? "Cerrada" : free ? (sel ? "Tuya" : "Libre") : "Ocupada";
        const pw = lab.length * 6.2 + 16;
        return (
          <g key={c.id} className={`am-court ${c.state} ${sel ? "sel" : ""}`} role="button" tabIndex={free ? 0 : -1}
            aria-label={`Cancha ${c.label}, ${lab}`} aria-pressed={sel} aria-disabled={!free}
            onClick={() => free && onPick(c.id)}
            onKeyDown={(e) => { if (free && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(c.id); } }}>
            <rect x={x - 4} y={y0 - 4} width={cw + 8} height={ch + 8} rx="3" fill="#0c1114" filter="url(#am-sh)" />
            <rect className="am-turf" x={x} y={y0} width={cw} height={ch} fill="url(#am-turf)" />
            <rect x={x + 0.8} y={y0 + 0.8} width={cw - 1.6} height={ch - 1.6} fill="none" stroke="#cfe6ff" strokeOpacity=".35" strokeWidth="1.5" />
            <g stroke="#f4f8ff" strokeWidth=".9" fill="none" opacity=".9">
              <path d={`M${x} ${my - sv}H${x + cw}M${x} ${my + sv}H${x + cw}M${mx} ${my - sv}V${my + sv}`} />
            </g>
            <path d={`M${x} ${my}H${x + cw}`} stroke="#eef3f8" strokeWidth="1.6" />
            {c.state === "busy" && [[.3, .18], [.7, .24], [.34, .8], [.66, .86]].map(([px, py], k) => (
              <circle key={k} cx={x + cw * px} cy={y0 + ch * py} r="3.6" fill={k % 2 ? "#ffb08a" : "#f3f4f2"} filter="url(#am-sh)" />
            ))}
            {[[x + 3, y0 + 3], [x + cw - 3, y0 + 3], [x + 3, y0 + ch - 3], [x + cw - 3, y0 + ch - 3]].map(([X, Y], k) => (
              <g key={k}><circle cx={X} cy={Y} r="24" fill="url(#am-cone)" /><circle cx={X} cy={Y} r="2.6" style={{ fill: "var(--accent)" }} /></g>
            ))}
            {sel && <rect className="am-sel" x={x - 3} y={y0 - 3} width={cw + 6} height={ch + 6} fill="none" style={{ stroke: "var(--accent)" }} strokeWidth="3" />}
            <text x={mx} y={my - 16} textAnchor="middle" className="am-num">{c.label}</text>
            <rect x={mx - pw / 2} y={my + 7} width={pw} height="18" rx="9" className="am-pill" />
            <text x={mx} y={my + 20} textAnchor="middle" className="am-lab">{lab}</text>
          </g>
        );
      })}

      {roof && (
        <g pointerEvents="none">
          {Array.from({ length: 9 }, (_, k) => {
            const Y = y0 - 24 + (k * (ch + 48)) / 8;
            const main = k % 4 === 0;
            return <path key={k} d={`M${ax} ${Y}H${ax + aw}`} style={{ stroke: main ? "var(--accent)" : "#c9d6df" }} strokeOpacity={main ? 0.5 : 0.12} strokeWidth={main ? 3 : 1} />;
          })}
          {[ax, ax + aw].flatMap((X) => [y0 - 24, y0 + ch / 2, y0 + ch + 24].map((Y) => (
            <rect key={`${X}-${Y}`} x={X - 4} y={Y - 4} width="8" height="8" rx="1.5" style={{ fill: "var(--accent)" }} filter="url(#am-sh)" />
          )))}
          {/* Techo que se desvanece al entrar (interior renderizado). */}
          <rect className="am-roof" x={ax - 6} y={y0 - 30} width={aw + 12} height={ch + 60} rx="6" fill="url(#am-ribs)" />
        </g>
      )}
    </svg>
  );
}
