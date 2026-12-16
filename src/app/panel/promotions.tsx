import { createClient } from "@/lib/supabase/server";
import { money, todayIn } from "@/lib/format";
import { PromoForm, PromoToggle } from "./promo-forms";

// Promociones (Club y Arena): de horario (automáticas) y con código.

const DAY = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const days = (w: number[] | null) => {
  if (!w) return "";
  const k = [...w].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).join(",");
  return k === "1,2,3,4,5" ? "lunes a viernes" : k === "6,0" ? "fin de semana" : w.length === 7 ? "todos los días" : k.split(",").map((d) => DAY[+d]).join(", ");
};
const dmy = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export async function PromotionsPanel({ clubId, timeZone }: { clubId: string; timeZone: string }) {
  const supabase = await createClient();
  const [{ data: promos }, { data: used }] = await Promise.all([
    supabase.from("promotions").select("id, name, kind, code, percent_off, amount_off_cents, weekdays, starts_time, ends_time, valid_from, valid_until, max_uses, once_per_phone, is_active")
      .eq("club_id", clubId).order("is_active", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("bookings").select("promo_id, discount_cents").eq("club_id", clubId).not("promo_id", "is", null)
      .in("status", ["reserved", "confirmed", "in_review", "completed", "no_show"]),
  ]);
  const today = todayIn(timeZone);
  const uses = new Map<string, { n: number; cents: number }>();
  for (const b of used ?? []) {
    const u = uses.get(b.promo_id!) ?? { n: 0, cents: 0 };
    uses.set(b.promo_id!, { n: u.n + 1, cents: u.cents + b.discount_cents });
  }

  return (
    <div className="grid gap-5">
      <section className="p-act">
        <header><div><b>Nueva promoción</b><small>Los descuentos se redondean a pesos completos. Si dos promociones de horario coinciden, se aplica la mayor.</small></div></header>
        <PromoForm today={today} />
      </section>

      {!promos?.length ? <p className="p-muted">Todavía no hay promociones.</p> : (
        <section className="p-act">
          <header><div><b>Promociones</b><small>Pausar no cambia las reservas que ya la usaron.</small></div></header>
          {promos.map((p) => {
            const expired = p.valid_until !== null && p.valid_until < today;
            const u = uses.get(p.id);
            return (
              <div key={p.id} className={`p-act-s ${!p.is_active || expired ? "p-fx-paused" : ""}`}>
                <p>
                  <b>{p.name}{p.code ? ` · ${p.code}` : ""}</b>
                  <span>{p.percent_off ? `−${p.percent_off} %` : `−${money(p.amount_off_cents ?? 0)}`}</span>
                </p>
                <small className="p-fx-who">
                  {p.kind === "schedule" ? `Automática ${days(p.weekdays)}, de ${p.starts_time!.slice(0, 5)} a ${p.ends_time!.slice(0, 5)}` : "Con código"}
                  {p.valid_from ? ` · desde ${dmy(p.valid_from)}` : ""}{p.valid_until ? ` · hasta ${dmy(p.valid_until)}` : ""}
                  {p.kind === "code" ? ` · ${u?.n ?? 0}${p.max_uses ? ` de ${p.max_uses}` : ""} usos${p.once_per_phone ? " · una vez por celular" : ""}` : ""}
                  {p.kind === "code" && u ? ` · ${money(u.cents)} descontados` : ""}
                </small>
                <div className="p-fx-actions">
                  {expired ? <small className="p-muted">Vencida</small> : <PromoToggle id={p.id} active={p.is_active} name={p.name} />}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
