"use client";

import { useTransition } from "react";
import { cancelEnrollment, setEntryPaid } from "./activity-actions";

export function CancelEnrollmentButton({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="mp" disabled={pending}
      onClick={() => { if (confirm(`¿Liberar el lugar de ${name}?`)) start(async () => { await cancelEnrollment({ id }); }); }}>
      {pending ? "…" : "Liberar lugar"}
    </button>
  );
}

export function PaidToggle({ id, paid }: { id: string; paid: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={`mp ${paid ? "p-paid" : ""}`} aria-pressed={paid} disabled={pending}
      onClick={() => start(async () => { await setEntryPaid({ id, paid: !paid }); })}>
      {pending ? "…" : paid ? "Pagada ✓" : "Marcar pagada"}
    </button>
  );
}
