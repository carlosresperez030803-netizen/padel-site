import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { StaffContext } from "@/lib/staff";
import { ChangePasswordForm, ResetStaffButton } from "./account-forms";

/** Mi cuenta: cambiar la propia contraseña y, para el propietario, restablecer la de recepción. */
export async function Account({ staff }: { staff: StaffContext }) {
  let reception: { id: string; email: string }[] = [];
  if (staff.role === "owner") {
    const { data: members } = await (await createClient())
      .from("club_members").select("user_id").eq("club_id", staff.club.id).eq("role", "reception");
    const admin = createServiceClient().auth.admin;
    reception = (await Promise.all((members ?? []).map(async (m) => {
      const { data } = await admin.getUserById(m.user_id);
      return { id: m.user_id, email: data.user?.email ?? "Sin correo" };
    }))).sort((a, b) => a.email.localeCompare(b.email));
  }
  return (
    <section id="cuenta" className="p-cfg">
      <header><h2>Mi cuenta</h2><p>Entras como {staff.email}. Si olvidas la contraseña, usa «¿Olvidaste tu contraseña?» al entrar.</p></header>
      <ChangePasswordForm email={staff.email ?? ""} />
      {staff.role === "owner" && (
        <div className="p-acc-team">
          <h3>Recepción</h3>
          <p className="p-muted">Si alguien de recepción olvida su contraseña, genera una nueva aquí y dásela en persona.</p>
          {reception.length ? <ul>{reception.map((r) => <ResetStaffButton key={r.id} userId={r.id} email={r.email} />)}</ul> : <p className="p-muted">Tu club no tiene cuentas de recepción.</p>}
        </div>
      )}
    </section>
  );
}
