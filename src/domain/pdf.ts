// PDF montado aqui mesmo, sem biblioteca: letras padrão do próprio PDF (Helvetica), linhas e blocos de cor no jeito do app.
import { brl } from "./money.ts";
import { itemName, pctLabel, periodLabel, type SpendGroup, type SpendReport, spends } from "./spendreport.ts";

// largura de cada letra (milésimos), do espaço ao "~": é o que permite alinhar os valores à direita
const W = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
const WB = "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584".split(" ").map(Number);

const SWAP: Record<string, string> = { "−": "-", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "\u00a0": " ", "\t": " ", "\n": " " };
/** Só o que a letra do PDF sabe escrever: acento do português fica; emoji e outros alfabetos saem. */
export function latin(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    const c = SWAP[ch] ?? ch;
    for (const x of c.length === 1 && c.charCodeAt(0) > 255 ? c.normalize("NFD") : c) {
      const n = x.codePointAt(0)!;
      if ((n >= 32 && n < 127) || (n > 160 && n < 256)) out += x;
    }
  }
  return out.replace(/ +/g, " ").trim();
}
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of s) {
    const base = ch.normalize("NFD").charCodeAt(0) - 32;
    w += (bold ? WB : W)[base] ?? 556;
  }
  return (w * size) / 1000;
}
export function fit(s: string, size: number, max: number, bold = false): string {
  if (textWidth(s, size, bold) <= max) return s;
  while (s && textWidth(`${s}...`, size, bold) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}...`;
}

const COLOR: Record<string, string> = { // as cores do tema claro (src/ui/theme.css)
  amarelo: "ffd23f", azul: "7cc6fe", salmao: "ff8a6b", lilas: "c7b8ff", menta: "5ee6b0", laranja: "ffa53a", rosa: "ff9ecb", areia: "f1dcb4", cinza: "dcd6cb", roxo: "b79cff", verde: "9be15d",
};
const INK = "121212", MUTED = "5b5b5b";
const n = (x: number) => String(Math.round(x * 100) / 100);
const rgb = (hex: string) => [0, 2, 4].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");

const PW = 595, PH = 842, M = 40, BOTTOM = 56; // A4 em pontos
const R = PW - M;

class Page {
  ops: string[] = [];
  text(x: number, y: number, s: string, size: number, o: { bold?: boolean; color?: string; right?: boolean; max?: number } = {}) {
    let t = latin(s);
    if (o.max) t = fit(t, size, o.max, o.bold);
    if (!t) return;
    const hex = [...t].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
    this.ops.push(`BT /${o.bold ? "B" : "F"} ${size} Tf ${rgb(o.color ?? INK)} rg ${n(o.right ? x - textWidth(t, size, o.bold) : x)} ${n(PH - y)} Td <${hex}> Tj ET`);
  }
  box(x: number, y: number, w: number, h: number, fill: string, border = 0) {
    this.ops.push(`${rgb(fill)} rg ${rgb(INK)} RG ${border} w ${n(x)} ${n(PH - y - h)} ${n(w)} ${n(h)} re ${border ? "B" : "f"}`);
  }
  line(y: number) { this.ops.push(`0.8 0.8 0.8 RG 0.5 w ${M} ${n(PH - y)} m ${R} ${n(PH - y)} l S`); }
}

function file(pages: Page[]): string {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ...pages.flatMap((p, i) => {
      const s = p.ops.join("\n");
      return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F 3 0 R /B 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`];
    }),
  ];
  let out = "%PDF-1.4\n"; // tudo em ASCII: posição no texto = posição no arquivo
  const at = objs.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/** Relatório em A4: total, tabela por categoria e, se pedir os detalhes, uma tabela para cada categoria. */
export function spendPdf(r: SpendReport, details: boolean, today: string): string {
  const pages: Page[] = [];
  let p!: Page, y = 0;
  const next = () => { pages.push(p = new Page()); y = M; };
  const room = (h: number) => y + h <= PH - BOTTOM;
  next();

  p.text(M, y + 18, "Despesas por categoria", 22, { bold: true });
  const when = periodLabel(r.from, r.to);
  p.text(M, y + 38, when[0].toUpperCase() + when.slice(1), 12, { bold: true });
  // contas: quantas linhas precisar
  let row = "", cy = y + 54;
  const put = () => { p.text(M, cy, row, 9.5, { color: MUTED, max: R - M }); cy += 12; };
  for (const a of r.accounts.map((x, i) => (i ? x : `Contas: ${x}`) + (i < r.accounts.length - 1 ? ", " : ""))) {
    if (row && textWidth(latin(row + a), 9.5) > R - M) { put(); row = ""; }
    row += a;
  }
  if (row) put();
  y = cy + 2;

  p.box(M + 3, y + 3, R - M, 44, INK);
  p.box(M, y, R - M, 44, COLOR.amarelo, 1.8);
  p.text(M + 14, y + 28, `Total · ${spends(r.count)}`, 12, { bold: true });
  p.text(R - 14, y + 30, brl(r.total), 19, { bold: true, right: true });
  y += 64;

  const head = () => {
    p.box(M, y, R - M, 20, INK);
    p.text(M + 26, y + 14, "Categoria", 9.5, { bold: true, color: "ffffff" });
    p.text(355, y + 14, "Gastos", 9.5, { bold: true, color: "ffffff", right: true });
    p.text(440, y + 14, "Parte", 9.5, { bold: true, color: "ffffff", right: true });
    p.text(R - 8, y + 14, "Valor", 9.5, { bold: true, color: "ffffff", right: true });
    y += 20;
  };
  head();
  for (const g of r.groups) {
    if (!room(20)) { next(); head(); }
    p.box(M + 8, y + 5, 10, 10, COLOR[g.color] ?? COLOR.cinza, 1);
    p.text(M + 26, y + 14, g.name, 10, { max: 230 });
    p.text(355, y + 14, String(g.items.length), 10, { right: true });
    p.text(440, y + 14, pctLabel(g.pct), 10, { right: true });
    p.text(R - 8, y + 14, brl(g.amount), 10, { bold: true, right: true });
    y += 20;
    for (const x of g.parts) {
      if (!room(16)) { next(); head(); }
      p.text(M + 40, y + 9, x.name, 9.5, { color: MUTED });
      p.text(355, y + 9, String(x.count), 9.5, { color: MUTED, right: true });
      p.text(R - 8, y + 9, brl(x.amount), 9.5, { color: MUTED, right: true });
      y += 16;
    }
    p.line(y);
  }
  if (!r.count) { p.text(M + 8, y + 16, "Nenhuma despesa neste período.", 10, { color: MUTED }); y += 20; }
  if (r.hasCard) { y += 14; p.text(M, y, "Compras no cartão contam no mês em que foram feitas.", 8.5, { color: MUTED }); }

  if (details) {
    const title = (g: SpendGroup, more: boolean) => {
      p.box(M, y, R - M, 22, COLOR[g.color] ?? COLOR.cinza, 1.4);
      p.text(M + 8, y + 15, g.name + (more ? " (continuação)" : ""), 11, { bold: true, max: 330 });
      if (!more) p.text(R - 8, y + 15, brl(g.amount), 11, { bold: true, right: true });
      y += 22;
    };
    y += 24;
    for (const g of r.groups) {
      if (!room(22 + 17 * Math.min(2, g.items.length))) next(); // título sozinho no pé da página, não
      title(g, false);
      for (const i of g.items) {
        if (!room(17)) { next(); title(g, true); }
        p.text(M + 8, y + 12, i.date.split("-").reverse().join("/"), 9, { color: MUTED });
        p.text(M + 66, y + 12, latin(itemName(i)) || "Sem nome", 9.5, { max: 235 });
        p.text(M + 310, y + 12, i.account, 9, { color: MUTED, max: 125 });
        p.text(R - 8, y + 12, brl(i.amount), 9.5, { right: true });
        y += 17;
        p.line(y);
      }
      y += 16;
    }
  }
  pages.forEach((pg, i) => {
    pg.text(M, PH - 28, `Grana · feito em ${today.split("-").reverse().join("/")}`, 8.5, { color: MUTED });
    pg.text(R, PH - 28, `Página ${i + 1} de ${pages.length}`, 8.5, { color: MUTED, right: true });
  });
  return file(pages);
}
