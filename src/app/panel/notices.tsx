import { ContactActions } from "./contact-actions";

export type Notice = {
  bookingId: string;
  title: string;
  detail: string;
  href: string | null;
  label: string;
  contacted: boolean;
};

// P81: lo que recepción tiene que avisar a mano. Sin envíos automáticos.
export function Notices({ groups }: { groups: { title: string; tone: string; items: Notice[] }[] }) {
  const visible = groups.filter((g) => g.items.length > 0);
  if (visible.length === 0) return null;
  return (
    <section className="mb-4 grid gap-3" aria-label="Avisos para recepción">
      {visible.map((g) => (
        <details key={g.title} className="p-sheet p-fold" open={g.items.some((n) => !n.contacted)}>
          <summary className="font-bold"><span className={`p-tag ${g.tone} mr-2`}>{g.items.filter((n) => !n.contacted).length}</span>{g.title}
            {g.items.some((n) => n.contacted) && <small className="p-muted ml-2 font-normal">{g.items.filter((n) => n.contacted).length} ya avisados</small>}
          </summary>
          <ul className="mt-1 grid gap-2">
            {[...g.items].sort((a, b) => Number(a.contacted) - Number(b.contacted)).map((n) => (
              <li key={n.bookingId} className="border-t border-[#222a2f] pt-2">
                <p className="text-sm"><b>{n.title}</b> <span className="p-muted">· {n.detail}</span></p>
                <div className="mt-1.5">
                  <ContactActions bookingId={n.bookingId} href={n.href} label={n.label} contacted={n.contacted} />
                </div>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
