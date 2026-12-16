import { NextResponse, type NextRequest } from "next/server";
import { requireStaff } from "@/lib/staff";
import { todayIn } from "@/lib/format";
import { loadReport, parsePeriod, previousPeriod, loadTotals, WEEKDAYS } from "@/lib/reports";
import { buildXlsx, type SheetSpec } from "@/lib/xlsx";

// Descarga del reporte en Excel. Solo el propietario, y solo en planes con reportes (Club y Arena).
export async function GET(request: NextRequest) {
  const staff = await requireStaff();
  if (staff.role !== "owner" || staff.club.plan === "directa") return new NextResponse("No disponible", { status: 403 });
  const tz = staff.club.timezone;
  const period = parsePeriod(Object.fromEntries(request.nextUrl.searchParams), todayIn(tz));
  const plan = staff.club.plan;
  const [r, before] = await Promise.all([
    loadReport(staff.club.id, tz, period, { withDetail: true, plan }),
    loadTotals(staff.club.id, tz, previousPeriod(period), plan),
  ]);
  const t = r.totals;
  const c = (cents: number) => cents / 100;
  const dmy = (d: string) => d.split("-").reverse().join("/");
  const title = `${staff.club.name} · del ${dmy(period.from)} al ${dmy(period.to)}`;

  const sheets: SheetSpec[] = [
    {
      name: "Por cancha", title,
      columns: [{ header: "Cancha", width: 12 }, { header: "Reservas", format: "int" }, { header: "Horas", format: "int" }, { header: "Ocupación", format: "percent" }, { header: "Importe", format: "money", width: 16 }],
      rows: r.courts.map((x) => [x.label, x.bookings, x.hours, x.occupancy, c(x.cents)]),
    },
    {
      name: "Por día", title,
      columns: [{ header: "Fecha", format: "date", width: 14 }, { header: "Día", width: 12 }, { header: "Reservas", format: "int" }, { header: "Horas", format: "int" }, { header: "Importe", format: "money", width: 16 }],
      rows: [...r.byDay].sort(([a], [b]) => a.localeCompare(b)).map(([d, v]) => {
        const dt = new Date(`${d}T00:00:00Z`);
        return [dt, WEEKDAYS[dt.getUTCDay()], v.bookings, v.hours, c(v.cents)];
      }),
    },
    {
      name: "Reservas", title,
      columns: [
        { header: "Folio", width: 10 }, { header: "Fecha y hora", format: "datetime", width: 17 }, { header: "Minutos", format: "int", width: 9 },
        { header: "Cancha", width: 8 }, { header: "Jugador", width: 24 }, { header: "Celular", width: 15 }, { header: "Canal", width: 11 },
        { header: "Estado", width: 13 }, { header: "Pago", width: 17 }, { header: "Renta", format: "money" }, { header: "Equipo", format: "money" },
        { header: "Total", format: "money" }, { header: "Pagado", format: "money" }, { header: "Saldo", format: "money" },
      ],
      rows: r.detail!.bookings.map((b) => [b.folio, b.start, b.minutes, b.court, b.player, b.phone, b.channel, b.status, b.payment, b.rent, b.extras, b.total, b.paid, Math.max(0, b.total - b.paid)]),
    },
    {
      name: "Pagos", title,
      columns: [
        { header: "Fecha y hora", format: "datetime", width: 17 }, { header: "Folio", width: 10 }, { header: "Jugador", width: 24 },
        { header: "Movimiento", width: 12 }, { header: "Forma de pago", width: 15 }, { header: "Importe", format: "money", width: 14 }, { header: "Motivo", width: 30 },
      ],
      rows: r.detail!.payments.map((p) => [p.at, p.folio, p.player, p.kind, p.method, p.amount, p.reason]),
    },
  ];

  const income = (x: typeof t) => x.rentCents + x.equipmentCents + x.classCents + x.tournamentCents;
  // El resumen mezcla formatos: dinero, conteos y porcentajes en filas distintas.
  const summary: [string, number, number, "money" | "int" | "percent"][] = [
    ["Ingresos del periodo", c(income(t)), c(income(before)), "money"],
    ["Rentas de cancha", c(t.rentCents), c(before.rentCents), "money"],
    ["Equipo rentado", c(t.equipmentCents), c(before.equipmentCents), "money"],
    ["Clases", c(t.classCents), c(before.classCents), "money"],
    ...(plan === "arena" ? [["Torneos (inscripciones pagadas)", c(t.tournamentCents), c(before.tournamentCents), "money"] as [string, number, number, "money"]] : []),
    ["Cobrado en caja", c(t.collectedCents), c(before.collectedCents), "money"],
    ...r.byMethod.map((m) => [`  · ${m.method}`, c(m.cents), 0, "money"] as [string, number, number, "money"]),
    ["Por cobrar de reservas del periodo", c(t.pendingCents), c(before.pendingCents), "money"],
    ["Ocupación", t.occupancy, before.occupancy, "percent"],
    ["Horas reservadas", t.hours, before.hours, "int"],
    ["Horas-cancha abiertas", t.openHours, before.openHours, "int"],
    ["Reservas", t.bookings, before.bookings, "int"],
    ["Por la web", t.web, before.web, "int"],
    ["En recepción", t.reception, before.reception, "int"],
    ["Cancelaciones", t.cancelled, before.cancelled, "int"],
    ["No llegaron", t.noShow, before.noShow, "int"],
    ["Lugares en clases", t.classSpots, before.classSpots, "int"],
  ];
  // Dinero y conteos van en hojas separadas para que cada columna tenga un solo formato.
  sheets.unshift({
    name: "Resumen", title,
    columns: [{ header: "Concepto", width: 36 }, { header: "Este periodo", width: 18, format: "money" }, { header: "Periodo anterior", width: 18, format: "money" }],
    rows: summary.filter((s) => s[3] === "money").map((s) => [s[0], s[1], s[2]]),
  });
  sheets.splice(1, 0, {
    name: "Ocupación", title,
    columns: [{ header: "Concepto", width: 36 }, { header: "Este periodo", width: 18, format: "int" }, { header: "Periodo anterior", width: 18, format: "int" }],
    rows: [
      ["Ocupación (%)", Math.round(t.occupancy * 1000) / 10, Math.round(before.occupancy * 1000) / 10],
      ...summary.filter((s) => s[3] === "int").map((s) => [s[0], s[1], s[2]] as [string, number, number]),
    ],
  });

  {
    sheets.push({
      name: "Equipo", title,
      columns: [{ header: "Artículo", width: 28 }, { header: "Cantidad", format: "int" }, { header: "Importe", format: "money", width: 16 }],
      rows: r.equipment.map((e) => [e.name, e.quantity, c(e.cents)]),
    }, {
      name: "Clases", title,
      columns: [{ header: "Fecha", format: "date", width: 13 }, { header: "Clase", width: 24 }, { header: "Profesor", width: 18 }, { header: "Inscritos", format: "int" }, { header: "Importe", format: "money", width: 16 }],
      rows: r.classes.map((k) => [new Date(`${k.date}T00:00:00Z`), k.title, k.coach, k.spots, c(k.cents)]),
    });
  }
  if (plan === "arena") {
    sheets.push({
      name: "Torneos", title,
      columns: [{ header: "Torneo", width: 28 }, { header: "Fecha", format: "date", width: 13 }, { header: "Categoría", width: 14 }, { header: "Parejas", format: "int" }, { header: "Pagadas", format: "int" }, { header: "Cobrado", format: "money", width: 16 }],
      rows: r.tournaments.map((x) => [x.name, new Date(`${x.date}T00:00:00Z`), x.category, x.pairs, x.paid, c(x.cents)]),
    });
  }

  const file = buildXlsx(sheets);
  const name = `reporte-${staff.club.slug}-${period.from}-a-${period.to}.xlsx`;
  return new NextResponse(file as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
