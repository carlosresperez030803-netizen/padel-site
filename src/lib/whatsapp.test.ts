import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES, fillTemplate, templateFor, waLink } from "./whatsapp";

describe("borradores de WhatsApp", () => {
  it("rellena las claves y deja vacías las que faltan", () => {
    expect(fillTemplate("Hola {nombre}, folio {folio}{x}", { nombre: "Ana", folio: "AB12CD" })).toBe("Hola Ana, folio AB12CD");
  });
  it("usa el texto del club si existe y el de fábrica si no", () => {
    expect(templateFor("vencido", { vencido: "Propio" })).toBe("Propio");
    expect(templateFor("vencido", {})).toBe(DEFAULT_TEMPLATES.vencido);
    expect(templateFor("vencido", { vencido: "  " })).toBe(DEFAULT_TEMPLATES.vencido);
  });
  it("arma el enlace wa.me sin el signo +", () => {
    expect(waLink("+529991234567", "Hola & adiós")).toBe("https://wa.me/529991234567?text=Hola%20%26%20adi%C3%B3s");
  });
});
