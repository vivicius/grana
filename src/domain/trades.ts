// Compras e vendas de um ativo (cripto, ação, FII, fundo): preço médio, lucro de cada compra e lucro já realizado.
// O preço médio é o da Receita: só compra muda a média; venda tira pela média e o que sobra é lucro (ou prejuízo).
import { isThousands } from "./money.ts";
import type { Account, Trade, Tx } from "./types.ts";

export interface TradeRow { trade: Trade; qtyAfter: number; avgAfter: number; profit: number | null } // profit: só nas vendas, em centavos

export interface Position {
  qty: number;
  cost: number; // centavos: quanto custou o que você ainda tem
  avg: number; // reais por unidade
  realized: number; // centavos: lucro das vendas
  income: number; // centavos: rendimentos recebidos (dividendos, aluguel de FII)
  bought: number; // centavos: tudo que já entrou
  sold: number; // centavos: tudo que já saiu
  fees: number;
  first: string | null;
  oversold: boolean; // vendeu mais do que tinha: falta lançar alguma compra
  rows: TradeRow[]; // em ordem de data
}

const EPS = 1e-9;
const ORDER: Record<Trade["side"], number> = { compra: 0, ganho: 1, rendimento: 2, venda: 3 }; // no mesmo dia, compra antes da venda
export const sortTrades = (ts: Trade[]) => [...ts].sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.side] - ORDER[b.side] || a.id.localeCompare(b.id));

export function position(trades: Trade[] | undefined, upTo?: string): Position {
  const p: Position = { qty: 0, cost: 0, avg: 0, realized: 0, income: 0, bought: 0, sold: 0, fees: 0, first: null, oversold: false, rows: [] };
  let cost = 0; // sem arredondar, para não acumular erro de centavo
  for (const t of sortTrades(trades ?? [])) {
    if (upTo && t.date > upTo) break;
    const fee = t.fee ?? 0;
    let profit: number | null = null;
    p.first ??= t.date;
    p.fees += fee;
    if (t.side === "compra") {
      p.qty += t.qty; cost += t.total + fee; p.bought += t.total + fee;
    } else if (t.side === "ganho") {
      p.qty += t.qty; cost += t.total; p.bought += t.total;
    } else if (t.side === "rendimento") {
      p.income += t.total - fee;
    } else {
      if (t.qty > p.qty + EPS) p.oversold = true;
      const q = Math.min(t.qty, p.qty);
      const out = p.qty > EPS ? (cost * q) / p.qty : 0;
      profit = Math.round(t.total - fee - out);
      p.realized += profit; p.sold += t.total - fee;
      cost -= out; p.qty -= q;
    }
    if (p.qty < EPS) { p.qty = 0; cost = 0; }
    p.rows.push({ trade: t, qtyAfter: p.qty, avgAfter: p.qty ? cost / 100 / p.qty : 0, profit });
  }
  p.qty = Number(p.qty.toPrecision(15));
  p.cost = Math.round(cost);
  p.avg = p.qty ? cost / 100 / p.qty : 0;
  return p;
}

export const tracked = (a: Pick<Account, "trades">) => !!a.trades?.length;

/**
 * Saldo "contábil" de um ativo com compras lançadas: o custo do que ele tem. O robô lança todo dia a variação
 * do preço em cima disso. `base` (só na posição que já existia antes) mantém o histórico no lugar.
 */
export function tradesBalance(a: Account, upTo?: string): number {
  return position((a.trades ?? []).map((t) => (t.base != null ? { ...t, total: t.base, fee: 0 } : t)), upTo).cost;
}

/** Preço de uma unidade naquela compra, em reais. */
export const unitPrice = (t: Pick<Trade, "qty" | "total">) => (t.qty ? t.total / 100 / t.qty : 0);

/** Quanto aquela compra rendeu até agora, se ainda tivesse tudo (em centavos). */
export const tradeGain = (t: Trade, price: number) => Math.round(t.qty * price * 100) - t.total - (t.fee ?? 0);

/** O que a pessoa já tinha antes de começar a lançar compras vira a primeira linha, para nada sumir. */
export function openingTrade(a: Account, invested: number, base: number): Trade | null {
  if (tracked(a) || !a.qty) return null;
  return { id: `abertura_${a.id}`, side: "compra", date: a.initialDate, qty: a.qty, total: Math.max(0, invested), base, note: "O que já tinha antes" };
}

/** O que gravar na conta quando a lista de compras muda. */
export function withTrades(a: Account, trades: Trade[]): Partial<Account> {
  const list = sortTrades(trades);
  const p = position(list);
  return { trades: list, qty: p.qty, invested: null, ...(list.length && list[0].date < a.initialDate ? { initialDate: list[0].date } : {}) };
}

const DAY = 86_400_000;
/**
 * O dinheiro desta compra já saiu da conta por um aviso do banco (ex.: Pix para a corretora)?
 * Mesmo valor, até 3 dias de distância, ainda como gasto solto. A mais perto da data ganha.
 */
export function paymentOf(cents: number, date: string, side: "compra" | "venda" | "rendimento", txs: Tx[], accounts: Account[]): Tx | null {
  const ok = new Set(accounts.filter((a) => a.type === "conta" && !a.archived).map((a) => a.id));
  const want = side === "compra" ? -Math.abs(cents) : Math.abs(cents);
  let best: Tx | null = null, gap = Infinity;
  for (const t of txs) {
    if (t.amount !== want || t.status !== "ok" || !ok.has(t.accountId) || t.transferId || t.billInstanceId) continue;
    if (t.kind !== "despesa" && t.kind !== "receita") continue;
    const g = Math.abs(Date.parse(t.date) - Date.parse(date)) / DAY;
    if (g <= 3 && g < gap) { best = t; gap = g; }
  }
  return best;
}

/**
 * Números com vírgula: "1.234,5678", "0,00012", "0.5" -> número. null = não entendi.
 * "1.500" sozinho é dúvida: em cripto e cota de fundo é 1,5; em dinheiro e em ação (`thousands`), mil e quinhentos.
 */
export function parseQty(text: string, thousands = false): number | null {
  let t = text.replace(/[^\d.,-]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if ((thousands && isThousands(t)) || (t.match(/\./g)?.length ?? 0) > 1) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 0.00012 -> "0,00012"; 1234.5 -> "1234,5" (para preencher campos) */
export const qtyInput = (n: number | null | undefined, digits = 10) => (n == null || !Number.isFinite(n) ? "" : Number(n.toPrecision(digits)).toLocaleString("pt-BR", { maximumFractionDigits: 12, useGrouping: false }));
export const qtyFmt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: n >= 1000 ? 2 : 8 });
/** Preço de uma unidade: 2 casas nos caros, mais casas nos baratos (SHIB custa R$ 0,00002). */
export const priceFmt = (reais: number, symbol = "R$") => `${symbol} ${reais.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: reais >= 1 || reais === 0 ? 2 : Math.min(10, 3 - Math.floor(Math.log10(reais))) })}`;
