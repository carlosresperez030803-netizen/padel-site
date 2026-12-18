import { Archivo, Bricolage_Grotesque, Caveat, DM_Serif_Display, Figtree } from "next/font/google";

// Letras de los estilos de club. Sin precarga: el navegador baja solo las del estilo que ve.
const bricolage = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"], weight: "variable", axes: ["opsz"], preload: false });
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], weight: ["400", "500", "600", "700"], preload: false });
const caveat = Caveat({ variable: "--font-caveat", subsets: ["latin"], weight: ["600"], preload: false });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: "variable", style: ["normal", "italic"], axes: ["wdth"], preload: false });
const dmSerif = DM_Serif_Display({ variable: "--font-dmserif", subsets: ["latin"], weight: "400", style: ["normal", "italic"], preload: false });

export const identityFonts = [bricolage, figtree, caveat, archivo, dmSerif].map((f) => f.variable).join(" ");
