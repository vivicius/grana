import { itemInvoiceMonth } from "./card.ts";
import { priceOf } from "./assets.ts";
import { inStartingValue } from "./start.ts";
import { tracked, tradesBalance } from "./trades.ts";
import { monthOf } from "./dates.ts";
import type { Account, Category, Market, Tx } from "./types.ts";

/** Saldo = valor inicial + lançamentos confirmados desde a data inicial (até `upTo`, se dado). */
export function balanceOf(acc: Account, txs: Tx[], upTo?: string): number {
  // ativo com compras lançadas: o custo do que ele tem + a variação de preço que o robô registra (a transferência já está na compra)
  const byTrades = tracked(acc);
  let s = byTrades ? tradesBalance(acc, upTo) : acc.initial;
  for (const t of txs) {
    if (t.accountId !== acc.id || t.status !== "ok" || inStartingValue(acc, t)) continue;
    if (byTrades && t.kind !== "rendimento" && t.kind !== "ajuste") continue;
    if (upTo && t.date > upTo) continue;
    s += t.amount;
  }
  return s;
}

/** Quanto vale hoje: cripto, ação e fundo pela cotação (se houver quantidade), o resto pelo saldo. */
export function marketValue(acc: Account, balance: number, market?: Market | null): number {
  if (tracked(acc) && !acc.qty) return 0; // vendeu tudo
  const p = acc.qty ? priceOf(acc, market) : null;
  return p ? Math.round(acc.qty! * p.brl * 100) : balance;
}

/** Mês em que um lançamento "conta": cartão pelo vencimento da fatura, o resto pela data. */
export function budgetMonth(t: Tx, acc: Account | undefined): string {
  if (acc?.type === "cartao") return itemInvoiceMonth(t, acc.closingDay ?? 7, acc.dueDay ?? 14);
  return monthOf(t.date);
}

export interface MonthSummary {
  month: string;
  income: number;
  expense: number; // positivo
  net: number;
  cardSpend: number;
  byCategory: { categoryId: string | null; amount: number }[]; // despesas, maior primeiro
  incomeByCategory: { categoryId: string | null; amount: number }[];
  txs: Tx[]; // despesas e receitas que contam neste mês
}

/** Receitas e despesas do mês. Transferências, rendimentos e ajustes ficam de fora. */
export function monthSummary(month: string, accounts: Account[], txs: Tx[], _categories?: Category[]): MonthSummary {
  const accById = new Map(accounts.map((a) => [a.id, a]));
  let income = 0, expense = 0, cardSpend = 0;
  const exp = new Map<string | null, number>();
  const inc = new Map<string | null, number>();
  const used: Tx[] = [];
  for (const t of txs) {
    if (t.kind !== "despesa" && t.kind !== "receita") continue;
    const acc = accById.get(t.accountId);
    if (budgetMonth(t, acc) !== month) continue;
    used.push(t);
    if (t.kind === "despesa") {
      expense -= t.amount; // estorno (positivo) reduz
      exp.set(t.categoryId, (exp.get(t.categoryId) ?? 0) - t.amount);
      if (acc?.type === "cartao") cardSpend -= t.amount;
    } else {
      income += t.amount;
      inc.set(t.categoryId, (inc.get(t.categoryId) ?? 0) + t.amount);
    }
  }
  const sorted = (m: Map<string | null, number>) =>
    [...m].map(([categoryId, amount]) => ({ categoryId, amount })).filter((x) => x.amount !== 0).sort((a, b) => b.amount - a.amount);
  return { month, income, expense, net: income - expense, cardSpend, byCategory: sorted(exp), incomeByCategory: sorted(inc), txs: used };
}

export interface CategorySlice { categoryId: string | null; amount: number }

/**
 * Gastos por categoria pela data da compra (como em Lançamentos), de `from` a `to` (aaaa-mm-dd, inclusive; vazio = sem limite).
 * Só despesas confirmadas; estorno desconta. Maior primeiro.
 */
/** Despesa confirmada que conta no mês dado (cartão pelo vencimento da fatura). Sem mês = qualquer data. */
export function isSpendIn(t: Tx, month: string | undefined, accById: Map<string, Account>): boolean {
  if (t.kind !== "despesa" || t.status !== "ok") return false;
  return !month || budgetMonth(t, accById.get(t.accountId)) === month;
}

/** Gastos por categoria no mês (cartão no mês da fatura, como o Planejamento), maior primeiro. Estorno desconta. */
export function spendingByCategory(txs: Tx[], accById: Map<string, Account>, month?: string): { total: number; slices: CategorySlice[] } {
  const m = new Map<string | null, number>();
  for (const t of txs) {
    if (!isSpendIn(t, month, accById)) continue;
    m.set(t.categoryId, (m.get(t.categoryId) ?? 0) - t.amount);
  }
  const slices = [...m].map(([categoryId, amount]) => ({ categoryId, amount })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
  return { total: slices.reduce((a, x) => a + x.amount, 0), slices };
}
