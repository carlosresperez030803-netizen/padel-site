import { describe, expect, it } from "vitest";
import { buildIcs } from "./ics";

describe("buildIcs", () => {
  it("usa UTC y escapa comas", () => {
    const ics = buildIcs({
      uid: "ABC123@x", start: "2026-12-17T19:00:00-06:00", end: "2026-12-17T20:30:00-06:00",
      title: "Pádel, cancha 02", location: "Sede, Mérida", description: "Folio ABC123", url: "https://x/f/1", now: "2026-12-15T00:00:00Z",
    });
    expect(ics).toContain("DTSTART:20261218T010000Z");
    expect(ics).toContain("DTEND:20261218T023000Z");
    expect(ics).toContain("SUMMARY:Pádel\\, cancha 02");
    expect(ics.split("\r\n")[0]).toBe("BEGIN:VCALENDAR");
  });
});
