import "server-only";
import { strToU8, zipSync } from "fflate";

// Escritor mínimo de archivos Excel (.xlsx), sin dependencias con vulnerabilidades.
// Cada hoja: encabezados en negritas, fila fija arriba, anchos de columna y formatos de dinero,
// porcentaje y fecha que Excel reconoce para sumar y filtrar.

export type CellFormat = "text" | "int" | "money" | "percent" | "datetime" | "date";
export type Column = { header: string; width?: number; format?: CellFormat };
export type SheetSpec = { name: string; title?: string; columns: Column[]; rows: (string | number | Date | null)[][] };

const STYLE: Record<CellFormat, number> = { text: 0, int: 2, money: 3, percent: 4, datetime: 5, date: 6 };
const HEADER = 1;
const TITLE = 7;

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
    // Caracteres de control que rompen el XML.
     
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

function colName(i: number) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Fecha local (ya convertida a la zona del club) como número de serie de Excel. */
function serial(d: Date) {
  return d.getTime() / 86_400_000 + 25569;
}

function cell(ref: string, v: string | number | Date | null, style: number) {
  if (v === null || v === "") return style ? `<c r="${ref}" s="${style}"/>` : "";
  if (v instanceof Date) return `<c r="${ref}" s="${style}"><v>${serial(v)}</v></c>`;
  if (typeof v === "number") return `<c r="${ref}" s="${style}"><v>${Number.isFinite(v) ? v : 0}</v></c>`;
  // Evita que un texto que empieza con = + - @ se interprete como fórmula (inyección CSV/Excel).
  const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `<c r="${ref}" t="inlineStr" s="${style === STYLE.text ? 0 : style}"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
}

function sheetXml(s: SheetSpec) {
  const offset = s.title ? 2 : 0;
  const rows: string[] = [];
  if (s.title) rows.push(`<row r="1">${cell("A1", s.title, TITLE)}</row>`);
  rows.push(`<row r="${offset + 1}">${s.columns.map((c, i) => cell(`${colName(i)}${offset + 1}`, c.header, HEADER)).join("")}</row>`);
  s.rows.forEach((r, ri) => {
    const n = offset + 2 + ri;
    rows.push(`<row r="${n}">${r.map((v, ci) => cell(`${colName(ci)}${n}`, v, STYLE[s.columns[ci]?.format ?? "text"])).join("")}</row>`);
  });
  const cols = s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 14}" customWidth="1"/>`).join("");
  const top = `${colName(0)}${offset + 2}`;
  const last = `${colName(s.columns.length - 1)}${offset + 1 + Math.max(1, s.rows.length)}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${offset + 1}" topLeftCell="${top}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols><sheetData>${rows.join("")}</sheetData>
${s.rows.length ? `<autoFilter ref="A${offset + 1}:${last}"/>` : ""}
</worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="0.0%"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy hh:mm"/><numFmt numFmtId="167" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF0"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="8">
<xf/>
<xf fontId="1" fillId="2" applyFont="1" applyFill="1"/>
<xf numFmtId="0" applyNumberFormat="1"/>
<xf numFmtId="164" applyNumberFormat="1"/>
<xf numFmtId="165" applyNumberFormat="1"/>
<xf numFmtId="166" applyNumberFormat="1"/>
<xf numFmtId="167" applyNumberFormat="1"/>
<xf fontId="2" applyFont="1"/>
</cellXfs>
</styleSheet>`;

export function buildXlsx(sheets: SheetSpec[]): Uint8Array {
  const names = sheets.map((s, i) => esc(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Hoja ${i + 1}`));
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(STYLES),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s)); });
  return zipSync(files, { level: 6 });
}
