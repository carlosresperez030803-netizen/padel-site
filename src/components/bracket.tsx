import type { ReactNode } from "react";

// Cuadro de eliminación directa (P55). Sin estado: sirve en la página del club y en el panel.
// «En vivo» = lo último que capturó el club; nada que parezca transmisión.

export type BracketMatch = {
  id: string;
  round: number;
  slot: number;
  pair1: string | null;
  pair2: string | null;
  isBye: boolean;
  winner: 1 | 2 | null;
  score: string | null;
};

export function roundName(round: number, rounds: number) {
  const left = rounds - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semifinales";
  if (left === 2) return "Cuartos";
  if (left === 3) return "Octavos";
  return `Ronda ${round}`;
}

export function Bracket({ matches, editor }: { matches: BracketMatch[]; editor?: (m: BracketMatch) => ReactNode }) {
  const rounds = Math.max(0, ...matches.map((m) => m.round));
  const final = matches.find((m) => m.round === rounds);
  const champion = final?.winner ? (final.winner === 1 ? final.pair1 : final.pair2) : null;
  return (
    <div className="bk">
      {champion && <p className="bk-champ"><span>Campeones</span><b>{champion}</b></p>}
      <div className="bk-scroll">
        {Array.from({ length: rounds }, (_, i) => i + 1).map((r) => (
          <section key={r} className="bk-round" aria-label={roundName(r, rounds)}>
            <h4>{roundName(r, rounds)}</h4>
            <ol>
              {matches.filter((m) => m.round === r).sort((a, b) => a.slot - b.slot).map((m) => (
                <li key={m.id} className={`bk-m${m.isBye ? " bye" : ""}`}>
                  <Side name={m.pair1} won={m.winner === 1} lost={m.winner === 2} bye={m.isBye && !m.pair1} />
                  <Side name={m.pair2} won={m.winner === 2} lost={m.winner === 1} bye={m.isBye && !m.pair2} />
                  {m.score && !m.isBye && <small className="bk-score">{m.score}</small>}
                  {editor && !m.isBye && editor(m)}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

function Side({ name, won, lost, bye }: { name: string | null; won: boolean; lost: boolean; bye: boolean }) {
  return (
    <p className={`bk-p${won ? " won" : ""}${lost ? " lost" : ""}`}>
      <span>{bye ? "Descansa" : name ?? "Por definir"}</span>
      {won && <i aria-label="Ganó">✓</i>}
    </p>
  );
}
