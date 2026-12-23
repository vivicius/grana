// Lucro dos investimentos: quanto vale hoje menos quanto entrou.
import { balanceOf } from "./balances.ts";
import { addDays, monthOf } from "./dates.ts";
import { inStartingValue } from "./start.ts";
import { position, tracked } from "./trades.ts";
import type { Account, Tx } from "./types.ts";

export const INVEST_TYPES = ["caixinha", "tesouro", "acao", "fundo", "cripto"];
const isFlow = (t: Tx) => t.kind !== "rendimento" && t.kind !== "ajuste"; // dinheiro que você pôs ou tirou
const priced = (a: Account) => (a.type === "acao" || a.type === "cripto" || a.type === "fundo") && !!a.qty;

/** Quanto você pôs menos quanto tirou, entre `from` e `to` (datas inclusivas), depois do valor inicial. */
export function netFlows(acc: Account, txs: Tx[], from = "", to = "9999-12-31"): number {
  let s = 0;
  for (const t of txs) {
    if (t.accountId !== acc.id || t.status !== "ok" || !isFlow(t) || inStartingValue(acc, t)) continue;
    if (t.date < from || t.date > to) continue;
    s += t.amount;
  }
  return s;
}

export interface AssetPerf {
  invested: number; // quanto entrou (o que você informou como investido, ou o valor no começo do app) + aportes − resgates
  gain: number;
  gainPct: number | null;
  sinceStart: boolean; // true = sem o valor investido informado: o lucro conta desde o começo do app
  monthGain: number | null; // null = sem como saber (ação/cripto de antes do mês, sem histórico de cotação)
}

/** O "investido" que faz o lucro de hoje ser o que o app do banco mostra (lucro > 0, prejuízo < 0). */
export function investedForGain(acc: Account, txs: Tx[], value: number, gain: number, today: string): number {
  return value - gain - netFlows(acc, txs, "", today);
}

export function assetPerf(acc: Account, txs: Tx[], value: number, today: string): AssetPerf {
  if (tracked(acc)) {
    // com as compras lançadas, o lucro é sobre o que custou o que ele ainda tem (vendas e dividendos ficam à parte)
    const p = position(acc.trades);
    const month = `${monthOf(today)}-01`;
    const gain = value - p.cost;
    return { invested: p.cost, gain, gainPct: p.cost > 0 ? gain / p.cost : null, sinceStart: false, monthGain: p.first && p.first >= month ? gain + p.realized + p.income : null };
  }
  const invested = (acc.invested ?? acc.initial) + netFlows(acc, txs, "", today);
  const gain = value - invested;
  const from = `${monthOf(today)}-01`;
  let monthGain: number | null;
  if (acc.initialDate >= from) monthGain = value - acc.initial - netFlows(acc, txs, "", today);
  else if (priced(acc)) monthGain = null;
  else monthGain = value - balanceOf(acc, txs, addDays(from, -1)) - netFlows(acc, txs, from, today);
  return { invested, gain, gainPct: invested > 0 ? gain / invested : null, sinceStart: acc.invested == null, monthGain };
}

/** Rendimentos lançados (juros das caixinhas, valorização atualizada à mão) por mês. */
export function yieldByMonth(accs: Account[], txs: Tx[], months: string[]): number[] {
  const ids = new Set(accs.map((a) => a.id));
  return months.map((m) => txs.filter((t) => ids.has(t.accountId) && t.status === "ok" && t.kind === "rendimento" && monthOf(t.date) === m).reduce((a, t) => a + t.amount, 0));
}
