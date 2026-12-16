import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

// «Mis reservas» (P52): el jugador se identifica una vez (folio + celular, o el enlace de su folio)
// y el servidor le deja una cookie firmada por club. Nada de esto llega al navegador como dato legible
// para otros sitios: httpOnly, firmada con una llave derivada de la secreta del servidor.

const DAYS = 30;
const cookieName = (slug: string) => `mr_${slug}`;

function key() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Falta SUPABASE_SECRET_KEY en el servidor.");
  return createHmac("sha256", secret).update("mis-reservas/v1").digest();
}
const sign = (body: string) => createHmac("sha256", key()).update(body).digest("base64url");

export type Player = { clubId: string; phone: string };

export async function setPlayer(slug: string, p: Player) {
  const body = Buffer.from(JSON.stringify({ c: p.clubId, p: p.phone, e: Date.now() + DAYS * 86_400_000 })).toString("base64url");
  (await cookies()).set(cookieName(slug), `${body}.${sign(body)}`, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: `/${slug}`, maxAge: DAYS * 86_400,
  });
}

export async function clearPlayer(slug: string) {
  (await cookies()).set(cookieName(slug), "", { httpOnly: true, sameSite: "lax", path: `/${slug}`, maxAge: 0 });
}

export async function getPlayer(slug: string, clubId: string): Promise<Player | null> {
  const raw = (await cookies()).get(cookieName(slug))?.value;
  if (!raw) return null;
  const [body, mac] = raw.split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString()) as { c: string; p: string; e: number };
    if (v.c !== clubId || v.e < Date.now() || !/^\+[1-9][0-9]{7,14}$/.test(v.p)) return null;
    return { clubId: v.c, phone: v.p };
  } catch {
    return null;
  }
}
