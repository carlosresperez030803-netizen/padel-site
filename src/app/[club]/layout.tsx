import "./identity.css";
import { identityFonts } from "@/lib/identity-fonts";

export default function ClubLayout({ children }: { children: React.ReactNode }) {
  return <div className={identityFonts}>{children}</div>;
}
