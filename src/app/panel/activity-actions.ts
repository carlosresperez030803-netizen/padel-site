"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/staff";

// Recepción y propietario gestionan inscritos. Las funciones SQL verifican que sean del club.

export async function cancelEnrollment(input: { id: string }): Promise<{ ok: boolean }> {
  const p = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!p.success) return { ok: false };
  await requireStaff();
  const { error } = await (await createClient()).rpc("cancel_enrollment", { p_enrollment_id: p.data.id });
  revalidatePath("/panel");
  return { ok: !error };
}

export async function setEntryPaid(input: { id: string; paid: boolean }): Promise<{ ok: boolean }> {
  const p = z.object({ id: z.string().uuid(), paid: z.boolean() }).safeParse(input);
  if (!p.success) return { ok: false };
  await requireStaff();
  const { error } = await (await createClient()).rpc("set_entry_paid", { p_entry_id: p.data.id, p_paid: p.data.paid });
  revalidatePath("/panel");
  return { ok: !error };
}
