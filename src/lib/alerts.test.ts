import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => { throw new Error("sin base"); } }));
import { reportError, scrub } from "./alerts";

describe("scrub", () => {
  it("quita teléfonos, correos, llaves e ids", () => {
    const out = scrub("ana@example.com +52 999 123 4567 sb_secret_abc123 0b9f5c1e-1111-4111-8111-111111111111");
    expect(out).not.toMatch(/ana@|4567|sb_secret_abc|0b9f5c1e/);
  });
  it("recorta mensajes largos", () => {
    expect(scrub("x".repeat(1000)).length).toBe(400);
  });
});

describe("reportError", () => {
  it("nunca lanza aunque la base falle", async () => {
    await expect(reportError({ source: "prueba", message: "boom" })).resolves.toBeUndefined();
  });
});
