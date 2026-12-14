import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, Manrope } from "next/font/google";
import "./globals.css";

// Directa usa Manrope; el panel usa Barlow (como en la maqueta).
const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"], weight: ["400", "600", "700", "800"] });
const barlow = Barlow({ variable: "--font-barlow", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const barlowCondensed = Barlow_Condensed({ variable: "--font-barlow-condensed", subsets: ["latin"], weight: ["800"], style: ["italic"] });

export const metadata: Metadata = {
  title: { default: "Reservas de pádel", template: "%s" },
  description: "Consulta horarios y reserva tu cancha desde el celular.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-MX" className={`${manrope.variable} ${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
