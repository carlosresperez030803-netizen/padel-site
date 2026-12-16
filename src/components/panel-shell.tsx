import { Ball } from "@/components/ball";

/** Marco de las pantallas sueltas del panel (entrar, recuperar contraseña). */
export function PanelShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="panel p-login">
      <svg className="p-login-court" viewBox="0 0 200 100" aria-hidden="true">
        <rect x="1" y="1" width="198" height="98" rx="2" />
        <line x1="30.5" y1="1" x2="30.5" y2="99" /><line x1="169.5" y1="1" x2="169.5" y2="99" />
        <line x1="30.5" y1="50" x2="169.5" y2="50" /><line className="net" x1="100" y1="-4" x2="100" y2="104" />
      </svg>
      <main className="p-login-card">
        <div className="p-logo mb-5"><Ball color="#d4f53c" line="#0d1114" /><b>Panel del club</b></div>
        {children}
      </main>
    </div>
  );
}
