// Minimal XLSX writer: inline strings, dates, clickable links, bold frozen header,
// filters and column widths. No external library. Compresses with the built-in
// CompressionStream when available (browsers, Node 18+), else stores uncompressed.

const enc = new TextEncoder();
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const MAX_CELL = 32000;

function esc(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const trunc = (s) => (s.length > MAX_CELL ? s.slice(0, MAX_CELL - 1) + "…" : s);

export function colName(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Excel stores dates as days since 1899-12-30, in local time.
export function excelDate(ms) {
  const offset = new Date(ms).getTimezoneOffset() * 60000;
  return +((ms - offset) / 86400000 + 25569).toFixed(6);
}

const sheetTitle = (n, used) => {
  let base = String(n || "Sheet").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Sheet";
  let name = base, i = 2;
  while (used.has(name.toLowerCase())) name = `${base.slice(0, 28)} ${i++}`;
  used.add(name.toLowerCase());
  return name;
};

function textCell(ref, value, style) {
  const s = trunc(String(value));
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${esc(s)}</t></is></c>`;
}

function sheetXml(sheet) {
  const cols = sheet.columns;
  const lastCol = colName(Math.max(cols.length - 1, 0));
  const lastRow = sheet.rows.length + 1;
  const links = [];
  let x = XML_HEAD + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`;
  x += `<dimension ref="A1:${lastCol}${lastRow}"/>`;
  x += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  x += '<sheetFormatPr defaultRowHeight="15"/>';
  x += "<cols>" + cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14}" customWidth="1"/>`).join("") + "</cols>";
  x += '<sheetData><row r="1">' + cols.map((c, i) => textCell(`${colName(i)}1`, c.header, 1)).join("") + "</row>";
  sheet.rows.forEach((row, ri) => {
    const r = ri + 2;
    let cells = "";
    row.forEach((cell, ci) => {
      if (cell == null || cell === "") return;
      const ref = colName(ci) + r;
      if (typeof cell === "number") { if (Number.isFinite(cell)) cells += `<c r="${ref}"><v>${cell}</v></c>`; return; }
      if (typeof cell === "object") {
        if (cell.t === "date") { if (cell.v) cells += `<c r="${ref}" s="${cell.dateOnly ? 3 : 2}"><v>${excelDate(cell.v)}</v></c>`; return; }
        if (cell.t === "link") {
          const label = cell.v || cell.href;
          if (!label) return;
          if (cell.href && /^https?:\/\//i.test(cell.href) && cell.href.length < 2000 && links.length < 60000) {
            links.push({ ref, href: cell.href });
            cells += textCell(ref, label, 4);
          } else cells += textCell(ref, label);
          return;
        }
        if (cell.v == null || cell.v === "") return;
        cells += textCell(ref, cell.v);
        return;
      }
      cells += textCell(ref, cell);
    });
    x += `<row r="${r}">${cells}</row>`;
  });
  x += "</sheetData>";
  if (sheet.rows.length) x += `<autoFilter ref="A1:${lastCol}${lastRow}"/>`;
  if (links.length) x += "<hyperlinks>" + links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`).join("") + "</hyperlinks>";
  x += '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  const rels = links.length
    ? XML_HEAD + `<Relationships xmlns="${NS_PKG}">` + links.map((l, i) =>
      `<Relationship Id="rId${i + 1}" Type="${NS_REL}/hyperlink" Target="${esc(l.href)}" TargetMode="External"/>`).join("") + "</Relationships>"
    : null;
  return { xml: x, rels, filterRef: sheet.rows.length ? `$A$1:$${lastCol}$${lastRow}` : null };
}

const STYLES = XML_HEAD + `<styleSheet xmlns="${NS_MAIN}">` +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>' +
  '<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE3ECEA"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// sheets: [{ name, columns: [{ header, width }], rows: [[cell]] }]
// cell: string | number | null | { t: "date", v: ms, dateOnly? } | { t: "link", v: label, href } | { v }
export async function buildXlsx(sheets, { compress = true } = {}) {
  const used = new Set();
  const names = sheets.map((s) => sheetTitle(s.name, used));
  const files = [];
  const built = sheets.map(sheetXml);
  const defined = built.map((b, i) => (b.filterRef ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i].replace(/'/g, "''"))}'!${b.filterRef}</definedName>` : "")).join("");

  files.push(["[Content_Types].xml", XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
    "</Types>"]);
  files.push(["_rels/.rels", XML_HEAD + `<Relationships xmlns="${NS_PKG}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  files.push(["xl/workbook.xml", XML_HEAD + `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><bookViews><workbookView/></bookViews><sheets>` +
    names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets>" +
    (defined ? `<definedNames>${defined}</definedNames>` : "") + "</workbook>"]);
  files.push(["xl/_rels/workbook.xml.rels", XML_HEAD + `<Relationships xmlns="${NS_PKG}">` +
    names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
    `<Relationship Id="rId${names.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`]);
  files.push(["xl/styles.xml", STYLES]);
  built.forEach((b, i) => {
    files.push([`xl/worksheets/sheet${i + 1}.xml`, b.xml]);
    if (b.rels) files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, b.rels]);
  });
  return zip(files.map(([name, text]) => [name, enc.encode(text)]), compress);
}

// ---------- ZIP ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

async function zip(entries, compress) {
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const packed = compress ? await deflateRaw(data) : null;
    const method = packed && packed.length < data.length ? 8 : 0;
    const body = method ? packed : data;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, method, true); local.setUint16(10, time, true); local.setUint16(12, date, true);
    local.setUint32(14, crc, true); local.setUint32(18, body.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    locals.push(new Uint8Array(local.buffer), nameBytes, body);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true); central.setUint16(10, method, true); central.setUint16(12, time, true);
    central.setUint16(14, date, true); central.setUint32(16, crc, true); central.setUint32(20, body.length, true);
    central.setUint32(24, data.length, true); central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    centrals.push(new Uint8Array(central.buffer), nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
