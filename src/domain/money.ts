// Dinheiro em centavos inteiros. Só vira texto na hora de mostrar.

const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmtUsd = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** 123456 -> "R$ 1.234,56" (com espaço normal, não o especial do Intl) */
export const brl = (cents: number) => fmt.format(cents / 100).replace(/ /g, " ");

/** Sem o "R$", para campos e listas compactas: 123456 -> "1.234,56" */
export const brlPlain = (cents: number) => brl(cents).replace(/^-?R\$\s?/, (m) => (m.startsWith("-") ? "-" : ""));

/** Dólar sem centavos para cotações grandes: 98420 -> "US$ 98.420" */
export const usd = (dollars: number) => `US$ ${fmtUsd.format(dollars)}`;

/** "1.500" e "12.345.678": ponto seguido de exatamente três números é milhar. "0.125" não é. */
export const isThousands = (t: string) => /^[1-9]\d{0,2}(\.\d{3})+$/.test(t);

/** "6,25" | "1.234,5" | "R$ 70.21" | "1.500" | "70" -> centavos. Texto inválido -> null. */
export function parseBRL(text: string): number | null {
  let t = text.replace(/[R$\s]/g, "").trim();
  if (!t) return null;
  const neg = t.startsWith("-");
  t = t.replace(/^[-+]/, "");
  if (t.includes(",") && t.includes(".")) t = t.replace(/\./g, "").replace(",", ".");
  else if (t.includes(",")) t = t.replace(",", ".");
  else if (isThousands(t) || (t.match(/\./g)?.length ?? 0) > 1) t = t.replace(/\./g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(t) && !/^\d+\.\d+$/.test(t)) return null;
  const n = Math.round(Number(t) * 100);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** Divide um total em N partes inteiras; os centavos que sobram vão para a primeira. */
export function splitCents(total: number, parts: number): number[] {
  const sign = Math.sign(total) || 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / parts);
  const out = Array.from({ length: parts }, () => base);
  out[0] += abs - base * parts;
  return out.map((v) => v * sign);
}

export const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** Valor com conta: "15,99+2", "3x4,50", "100/3". Mesmo formato de número do parseBRL; × e ÷ antes de + e −. */
export function evalMoney(text: string): number | null {
  const t = text.replace(/R\$|\s/g, "").replace(/[×xX]/g, "*").replace(/÷/g, "/").replace(/[+\-*/]+$/, "");
  if (!t) return null;
  if (!/[+*/]|\d-/.test(t)) return parseBRL(t);
  const parts = t.split(/([+\-*/])/).filter((x) => x !== "");
  const terms: number[] = []; // em reais, com sinal
  let op = "+";
  let cur: number | null = null; // produto/quociente em andamento
  let pending: string | null = null;
  for (const p of parts) {
    if ("+-*/".includes(p)) { if (pending) return null; pending = p; continue; }
    const c = parseBRL(p);
    if (c == null || c < 0) return null;
    const v = c / 100;
    if (cur == null) cur = v;
    else if (pending === "*") cur *= v;
    else if (pending === "/") { if (v === 0) return null; cur /= v; }
    else { terms.push(op === "-" ? -cur : cur); op = pending ?? "+"; cur = v; }
    pending = null;
  }
  if (cur == null) return null;
  terms.push(op === "-" ? -cur : cur);
  const n = Math.round(terms.reduce((a, b) => a + b, 0) * 100);
  return Number.isFinite(n) ? n : null;
}
