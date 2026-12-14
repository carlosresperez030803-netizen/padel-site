import { describe, expect, it } from "vitest";
import { money, nextDays, normalizeMxPhone, timeIn } from "./format";

describe("format", () => {
  it("formatea pesos sin centavos cuando son exactos", () => {
    expect(money(45000)).toBe("$450");
    expect(money(12050)).toBe("$120.50");
  });
  it("muestra la hora de Mérida", () => {
    expect(timeIn("2026-12-22T01:00:00Z", "America/Merida")).toBe("19:00");
  });
  it("calcula los días locales del club", () => {
    const days = nextDays("America/Merida", 2, new Date("2026-12-15T03:00:00Z"));
    expect(days[0].date).toBe("2026-12-14"); // aún es lunes 14 en Mérida
    expect(days[1].date).toBe("2026-12-15");
  });
  it("normaliza teléfonos mexicanos", () => {
    expect(normalizeMxPhone("999 123 4567")).toBe("+529991234567");
    expect(normalizeMxPhone("+52 999 123 4567")).toBe("+529991234567");
    expect(normalizeMxPhone("12345")).toBeNull();
  });
});

import { zonedDayRange } from "./format";
describe("zonedDayRange", () => {
  it("convierte el día de Mérida (UTC−6) a UTC", () => {
    expect(zonedDayRange("2026-12-14", "America/Merida")).toEqual({
      start: "2026-12-14T06:00:00.000Z",
      end: "2026-12-15T06:00:00.000Z",
    });
  });
});

describe("utcOffsetOn", () => {
  it("da el desfase de Mérida", async () => {
    const { utcOffsetOn } = await import("./format");
    expect(utcOffsetOn("2026-12-14", "America/Merida")).toBe("-06:00");
    expect(utcOffsetOn("2026-12-14", "UTC")).toBe("+00:00");
  });
});
