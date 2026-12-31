// Planilha .xlsx montada aqui mesmo, sem biblioteca: um .zip sem compressão com os XML que o Excel e o Google Planilhas leem.
import { itemName, periodLabel, type SpendReport } from "./spendreport.ts";

type Cell = string | number | null | { v: number | string; s: number; f?: string }; // s = estilo (posição em STYLES)
interface SheetData { name: string; widths: number[]; rows: Cell[][]; head: number; filter?: string } // head: linha do cabeçalho (fica presa no topo)

const S = { head: 1, money: 2, date: 3, pct: 4, bold: 5, boldMoney: 6, title: 7 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;\\-&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFD23F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="medium"><color rgb="FF121212"/></top><bottom style="medium"><color rgb="FF121212"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// caracteres de controle não podem existir num XML: o Excel recusaria o arquivo inteiro
// deno-lint-ignore no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i: number) => String.fromCharCode(65 + i);
const serial = (d: string) => Math.round((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);

function sheetXml(s: SheetData): string {
  const cell = (c: Cell, r: number, i: number) => {
    if (c == null || c === "") return "";
    const { v, s: st, f } = typeof c === "object" ? c : { v: c, s: 0, f: undefined };
    const at = `r="${col(i)}${r}"${st ? ` s="${st}"` : ""}`;
    // texto vai como texto: um nome começando com "=" nunca vira fórmula
    return typeof v === "string" ? `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>` : `<c ${at}>${f ? `<f>${f}</f>` : ""}<v>${v}</v></c>`;
  };
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${s.head}" topLeftCell="A${s.head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${s.rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => cell(c, i + 1, j)).join("")}</row>`).join("")}</sheetData>${s.filter ? `<autoFilter ref="${s.filter}"/>` : ""}</worksheet>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  // campos iguais no cabeçalho de cada arquivo e no índice do fim; data fixa 01/01/1980 e nomes em UTF-8 (0x800)
  const common = (dv: DataView, at: number, crc: number, size: number, name: number) => {
    dv.setUint16(at, 20, true); dv.setUint16(at + 2, 0x800, true); dv.setUint16(at + 8, 0x21, true);
    dv.setUint32(at + 10, crc, true); dv.setUint32(at + 14, size, true); dv.setUint32(at + 18, size, true); dv.setUint16(at + 22, name, true);
  };
  for (const [path, text] of files) {
    const name = enc.encode(path), data = enc.encode(text), crc = crc32(data);
    const h = new Uint8Array(30 + name.length), hv = new DataView(h.buffer);
    hv.setUint32(0, 0x04034b50, true); common(hv, 4, crc, data.length, name.length); h.set(name, 30);
    const c = new Uint8Array(46 + name.length), cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(cv, 6, crc, data.length, name.length); cv.setUint32(42, offset, true); c.set(name, 46);
    parts.push(h, data); central.push(c);
    offset += h.length + data.length;
  }
  const size = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const p of [...parts, ...central, end]) { out.set(p, at); at += p.length; }
  return out;
}

function workbook(sheets: SheetData[]): Uint8Array<ArrayBuffer> {
  const X = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
  const pkg = "http://schemas.openxmlformats.org/package/2006", doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", ct = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const names = sheets.map((s, i) => (s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${s.name}'!${s.filter.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}</definedName>` : "")).join("");
  return zip([
    ["[Content_Types].xml", `${X}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${doc}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${names ? `<definedNames>${names}</definedNames>` : ""}</workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${pkg}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${doc}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${doc}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}

/** Aba "Por categoria" com os totais e, se pedir os detalhes, aba "Gastos" com um por linha (dá para filtrar). */
export function spendXlsx(r: SpendReport, details: boolean): Uint8Array<ArrayBuffer> {
  const h = (xs: string[]): Cell[] => xs.map((v) => ({ v, s: S.head }));
  const money = (c: number): Cell => ({ v: c / 100, s: S.money });
  const HEAD = 4;
  // o total soma só as linhas das categorias: condomínio e luz já estão dentro de Moradia
  const lines = r.groups.flatMap((g): { main: boolean; cells: Cell[] }[] => [
    { main: true, cells: [g.name, g.items.length, g.pct == null ? null : { v: g.pct, s: S.pct }, money(g.amount)] },
    ...g.parts.map((p) => ({ main: false, cells: [`      ${p.name}`, p.count, null, money(p.amount)] })),
  ]);
  const total = (c: string) => (r.count ? lines.flatMap((l, i) => (l.main ? [`${c}${HEAD + 1 + i}`] : [])).join("+") : undefined);
  const sheets: SheetData[] = [{
    name: "Por categoria", widths: [30, 12, 12, 16], head: HEAD,
    rows: [
      [{ v: `Despesas de ${periodLabel(r.from, r.to)}`, s: S.title }], [`Contas: ${r.accounts.join(", ")}`], [],
      h(["Categoria", "Gastos", "Parte", "Valor"]),
      ...lines.map((l) => l.cells),
      [{ v: "Total", s: S.bold }, { v: r.count, s: S.bold, f: total("B") }, { v: " ", s: S.bold }, { v: r.total / 100, s: S.boldMoney, f: total("D") }],
    ],
  }];
  if (details) {
    const items = r.groups.flatMap((g) => g.items.map((i) => ({ g, i }))).sort((a, b) => a.i.date.localeCompare(b.i.date));
    sheets.push({
      name: "Gastos", widths: [12, 36, 22, 24, 14, 14, 40], head: 1, filter: `A1:G${items.length + 1}`,
      rows: [h(["Data", "Descrição", "Categoria", "Conta", "Conta no mês", "Valor", "Observação"]),
        ...items.map(({ g, i }): Cell[] => [{ v: serial(i.date), s: S.date }, itemName(i), g.name, i.account, `${i.month.slice(5)}/${i.month.slice(0, 4)}`, money(i.amount), i.note])],
    });
  }
  return workbook(sheets);
}
