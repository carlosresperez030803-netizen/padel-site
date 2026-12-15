"use client";

import Link from "next/link";
import { useState } from "react";
import { Ball } from "@/components/ball";

type Club = { slug: string; name: string; city: string | null; color: string; courts: number };

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function ClubFinder({ clubs }: { clubs: Club[] }) {
  const [q, setQ] = useState("");
  const shown = clubs.filter((c) => fold(`${c.name} ${c.city ?? ""}`).includes(fold(q.trim())));
  return (
    <>
      {clubs.length > 4 && (
        <label className="h-search">
          <span className="sr-only">Busca por club o ciudad</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por club o ciudad" />
        </label>
      )}
      {shown.length === 0 ? (
        <p className="h-lead">{clubs.length === 0 ? "Todavía no hay clubes publicados." : "Ningún club coincide. Prueba con la ciudad."}</p>
      ) : (
        <ul className="h-clubs">
          {shown.map((c) => (
            <li key={c.slug} style={{ "--club": c.color } as React.CSSProperties}>
              <Link href={`/${c.slug}`} className="h-club">
                <span className="h-club-band"><Ball color="#fff" line={c.color} size={34} /></span>
                <span className="h-club-body">
                  <b>{c.name}</b>
                  {c.city && <span>{c.city}</span>}
                  {c.courts > 0 && <small>{c.courts} {c.courts === 1 ? "cancha" : "canchas"}</small>}
                </span>
                <span className="h-club-go">Reservar</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
