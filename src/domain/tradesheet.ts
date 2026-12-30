// Compras e vendas para o Excel e de volta: baixar a tabela, ou colar a planilha que a pessoa já tem.
import { assetName, type AssetGuess, guessAsset, isAsset, tickerLabel, tickerOf } from "./assets.ts";
import { bankKey, bankName } from "./banks.ts";
import { normalize } from "./text.ts";
import { parseQty, position, unitPrice } from "./trades.ts";
import type { Account, Trade } from "./types.ts";

const SIDE: Record<Trade["side"], string> = { compra: "Compra", venda: "Venda", rendimento: "Rendimento", ganho: "Ganho" };
const n = (x: number | undefined | null, d = 12) => (x == null ? "" : x.toLocaleString("pt-BR", { maximumFractionDigits: d, useGrouping: false }));
const cell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : /^[=+@]/.test(s) ? `'${s}` : s);

/** Arquivo que o Excel brasileiro abre direto (ponto e vírgula, vírgula decimal). */
export function tradesCsv(accounts: Account[]): string {
  const rows = accounts.flatMap((a) => position(a.trades).rows.map((r) => ({ a, r }))).sort((x, y) => x.r.trade.date.localeCompare(y.r.trade.date));
  const head = ["Data", "Operação", "Ativo", "Nome", "Onde", "Quantidade", "Preço", "Total", "Taxa", "Dólar", "Total US$", "Lucro da venda", "Quantidade depois", "Preço médio depois", "Observação"];
  const body = rows.map(({ a, r: { trade: t, qtyAfter, avgAfter, profit } }) => [
    t.date.split("-").reverse().join("/"), SIDE[t.side], tickerLabel(a), a.name, bankName(a.bank), n(t.qty || null), n(t.qty && t.total ? unitPrice(t) : null, 8), n(t.total / 100, 2),
    n(t.fee ? t.fee / 100 : null, 2), n(t.rate, 4), n(t.usd, 2), n(profit == null ? null : profit / 100, 2), n(qtyAfter), n(avgAfter, 8), t.note ?? "",
  ]);
  return "\uFEFF" + [head, ...body].map((l) => l.map(cell).join(";")).join("\r\n");
}

type Key = "date" | "side" | "what" | "name" | "where" | "qty" | "price" | "total" | "fee" | "note" | "skip";
const HEADS: [RegExp, Key][] = [
  [/DEPOIS|LUCRO|DOLAR|US\$|MEDIO|ATUAL|HOJE/, "skip"], [/^(DATA|DIA|QUANDO)/, "date"], [/^(OPERACAO|TIPO|C\/V|MOVIMENTO|LADO)/, "side"],
  [/^(ATIVO|MOEDA|CODIGO|PAPEL|O QUE|CRIPTO|TICKER|ACAO|FUNDO|CNPJ|SIMBOLO)/, "what"], [/^NOME/, "name"], [/^(ONDE|CORRETORA|BANCO|EXCHANGE|LOCAL)/, "where"],
  [/^(QUANTIDADE|QTDE?|QUANT|UNIDADES|COTAS)/, "qty"], [/^(PRECO|COTACAO|UNITARIO|VALOR UNIT|VALOR DA COTA)/, "price"], [/^(TOTAL|VALOR|PAGO|INVESTIDO|CUSTO)/, "total"],
  [/^(TAXA|CORRETAGEM|CUSTOS)/, "fee"], [/^(OBS|NOTA|COMENT)/, "note"],
];

export function parseDay(text: string): string | null {
  const t = text.trim();
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s|$)/.exec(t);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : br ? [br[3].length === 2 ? `20${br[3]}` : br[3], br[2], br[1]] : ["", "", ""];
  if (!y) return null;
  const day = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const x = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(+x) && x.toISOString().slice(0, 10) === day ? day : null;
}

const sideOf = (s: string): Trade["side"] | null => {
  const t = normalize(s);
  return /^(C|COMPR|APORTE|ENTRADA|BUY)/.test(t) ? "compra" : /^(V|SAIDA|RESGATE|SELL)/.test(t) ? "venda" : /^(REND|DIVID|JCP|JUROS|PROVENTO)/.test(t) ? "rendimento" : /^(GANH|STAK|BONUS|AIRDROP)/.test(t) ? "ganho" : null;
};

export interface PastedRow { line: string; error?: string; guess?: AssetGuess; name?: string; bank?: string; trade?: Omit<Trade, "id"> }

function split(line: string, sep: string): string[] {
  if (sep !== ";" && sep !== ",") return line.split(sep).map((c) => c.trim());
  const out: string[] = [];
  let cur = "", quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === sep && !quoted) { out.push(cur.trim()); cur = ""; } else cur += ch;
  }
  return [...out, cur.trim()];
}

/** Lê o que foi copiado do Excel (ou um CSV). Com cabeçalho, usa os nomes das colunas; sem, adivinha pelo conteúdo. */
export function parsePasted(text: string, today: string): PastedRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().replace(/[;\t,]/g, ""));
  if (!lines.length) return [];
  const sep = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
  const first = split(lines[0], sep).map((c) => HEADS.find(([re]) => re.test(normalize(c)))?.[1] ?? null);
  const head = first.includes("date") && first.includes("what") ? first : null;
  return lines.slice(head ? 1 : 0).map((line): PastedRow => {
    const c = split(line, sep);
    const v: Partial<Record<Key, string>> = {};
    if (head) head.forEach((k, i) => { if (k && c[i] && v[k] == null) v[k] = c[i]; });
    else {
      const nums: string[] = [];
      for (const x of c) {
        if (!x) continue;
        if (!v.date && parseDay(x)) v.date = x;
        else if (!v.what && guessAsset(x)?.sure) v.what = x;
        else if (/^[R$US\s\d.,]+$/.test(x) && /\d/.test(x)) nums.push(x);
        else if (!v.side && sideOf(x)) v.side = x;
        else if (!v.where) v.where = x;
      }
      [v.qty, v.price, v.total] = nums.length === 2 ? [nums[0], undefined, nums[1]] : nums;
    }
    const bad = (error: string) => ({ line, error });
    const date = parseDay(v.date ?? "");
    if (!date) return bad("não achei a data");
    if (date > today) return bad("a data está no futuro");
    const guess = guessAsset(v.what ?? "");
    if (!guess) return bad("não reconheci o ativo");
    const side = v.side ? sideOf(v.side) : "compra";
    if (!side) return bad(`não entendi a operação “${v.side}”`);
    const qty = parseQty(v.qty ?? "", guess.type === "acao") ?? 0, price = parseQty(v.price ?? ""), sum = parseQty(v.total ?? "", true);
    const reais = sum || (price && qty ? price * qty : 0);
    if (side !== "rendimento" && !qty) return bad("falta a quantidade");
    if (side !== "ganho" && !reais) return bad("falta o preço ou o total");
    const fee = Math.round((parseQty(v.fee ?? "", true) ?? 0) * 100);
    return {
      line, guess, name: v.name, bank: v.where ? bankKey(v.where) : undefined,
      trade: { side, date, qty: side === "rendimento" ? 0 : qty, total: side === "ganho" ? 0 : Math.round(reais * 100), ...(fee ? { fee } : {}), ...(v.note ? { note: v.note } : {}) },
    };
  });
}

export interface PastePlan { accounts: Account[]; added: number; repeated: number }

/** Distribui as linhas nas contas certas (cria as que faltam). O que já está lançado igual não entra de novo. */
export function planPaste(rows: PastedRow[], accounts: Account[], make: (g: AssetGuess, name: string | undefined, bank: string | undefined, date: string, i: number) => Account, open: (a: Account) => Trade[], save: (a: Account, ts: Trade[]) => Account, newId: () => string): PastePlan {
  const touched = new Map<string, { acc: Account; trades: Trade[] }>();
  const all = accounts.filter((a) => isAsset(a) && !a.archived);
  let added = 0, repeated = 0;
  for (const r of rows) {
    if (!r.trade || !r.guess) continue;
    const pool = [...all.filter((a) => !touched.has(a.id)), ...[...touched.values()].map((t) => t.acc)].filter((a) => a.type === r.guess!.type && tickerOf(a) === r.guess!.ticker);
    let acc = r.bank ? pool.find((a) => a.bank === r.bank) : pool.find((a) => !a.bank) ?? pool[0];
    acc ??= make(r.guess, r.guess.type === "cripto" ? assetName("cripto", r.guess.ticker) : r.name, r.bank, r.trade.date, all.length + touched.size);
    const t = touched.get(acc.id) ?? touched.set(acc.id, { acc, trades: open(acc) }).get(acc.id)!;
    if (t.trades.some((x) => x.date === r.trade!.date && x.side === r.trade!.side && Math.abs(x.qty - r.trade!.qty) < 1e-9 && x.total === r.trade!.total)) { repeated++; continue; }
    t.trades.push({ ...r.trade, id: newId() });
    added++;
  }
  return { accounts: [...touched.values()].map((t) => save(t.acc, t.trades)), added, repeated };
}
