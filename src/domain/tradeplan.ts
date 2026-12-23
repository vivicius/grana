// O que gravar quando a pessoa lança, muda ou apaga uma compra/venda: a conta do ativo e, se o dinheiro saiu de
// (ou voltou para) uma conta daqui, a transferência. Puro: não grava nada, só diz o que gravar.
import { assetName, tickerOf } from "./assets.ts";
import { balanceOf } from "./balances.ts";
import { assetPerf } from "./invest.ts";
import { openingTrade, paymentOf, tracked, withTrades } from "./trades.ts";
import type { Account, Trade, Tx } from "./types.ts";

export interface TradeOps { account: Account; sets: Tx[]; dels: string[] }
export interface TradeCtx { txs: Tx[]; accounts: Account[]; today: string; now: number; newId: () => string }

const FROM_BANK: Tx["source"][] = ["notificacao", "importacao"]; // já existia antes da compra: ao desligar, volta a ser um gasto solto

export const tradeTitle = (acc: Account, side: Trade["side"]) => {
  const n = acc.type === "cripto" ? assetName("cripto", tickerOf(acc)) : acc.type === "acao" ? tickerOf(acc) : acc.name;
  return `${{ compra: "Compra de", venda: "Venda de", rendimento: "Rendimento de", ganho: "Ganho de" }[side]} ${n}`;
};

/** Quanto mexe na conta do banco: compra = total + taxa; venda e rendimento = total − taxa. */
export const cashOf = (t: Pick<Trade, "side" | "total" | "fee">) => (t.side === "ganho" ? 0 : t.side === "compra" ? t.total + (t.fee ?? 0) : t.total - (t.fee ?? 0));

/** A conta do banco ligada a esta compra (para preencher o formulário ao editar). */
export function paidFrom(t: Trade | undefined, assetId: string, txs: Tx[]): string | null {
  if (!t) return null;
  if (t.txId) return txs.find((x) => x.id === t.txId)?.accountId ?? null;
  return t.transferId ? txs.find((x) => x.transferId === t.transferId && x.accountId !== assetId)?.accountId ?? null : null;
}

/** A compra dona deste lançamento (o app abre a compra em vez do lançamento). */
export function tradeOfTx(tx: Tx, accounts: Account[]): { acc: Account; trade: Trade } | null {
  if (!tx.transferId && tx.kind !== "receita") return null;
  for (const acc of accounts) {
    const trade = acc.trades?.find((t) => (tx.transferId && t.transferId === tx.transferId) || t.txId === tx.id);
    if (trade) return { acc, trade };
  }
  return null;
}

function unlink(t: Trade | undefined, txs: Tx[]): { sets: Tx[]; dels: string[] } {
  const sets: Tx[] = [], dels: string[] = [];
  if (!t || (!t.transferId && !t.txId)) return { sets, dels };
  for (const x of txs) {
    if (!((t.transferId && x.transferId === t.transferId) || x.id === t.txId)) continue;
    if (FROM_BANK.includes(x.source) && x.id !== `${t.transferId}_a`) sets.push({ ...x, kind: x.amount < 0 ? "despesa" : "receita", transferId: undefined, peerAccountId: undefined });
    else dels.push(x.id);
  }
  return { sets, dels };
}

/** A posição que já existia vira a primeira linha. `qty` corrige a quantidade quando o app não sabia. */
export function withOpening(acc: Account, ctx: Pick<TradeCtx, "txs" | "today">, qty?: number | null): Trade[] {
  if (tracked(acc)) return acc.trades!;
  const a = qty ? { ...acc, qty } : acc;
  const base = balanceOf(a, ctx.txs.filter((t) => t.kind !== "rendimento" && t.kind !== "ajuste"), ctx.today);
  const o = openingTrade(a, assetPerf(a, ctx.txs, 0, ctx.today).invested, base);
  return o ? [o] : [];
}

export function planSave(acc: Account, trade: Trade, payFrom: string | null, ctx: TradeCtx, openingQty?: number | null): TradeOps {
  const before = withOpening(acc, ctx, openingQty);
  const un = unlink(before.find((t) => t.id === trade.id), ctx.txs);
  const sets = new Map(un.sets.map((t) => [t.id, t]));
  const loose = ctx.txs.filter((t) => !un.dels.includes(t.id)).map((t) => sets.get(t.id) ?? t);
  const { transferId: _t, txId: _x, ...rest } = trade;
  const t: Trade = { ...rest };
  const cents = cashOf(t);
  if (payFrom && cents > 0) {
    const name = tradeTitle(acc, t.side);
    const sign = t.side === "compra" ? -1 : 1;
    const known = paymentOf(cents, t.date, t.side === "compra" ? "compra" : "venda", loose.filter((x) => x.accountId === payFrom), ctx.accounts);
    const base = { date: t.date, categoryId: null, name, description: name, status: "ok" as const, source: "manual" as const, createdAt: ctx.now };
    if (t.side === "rendimento") {
      const x: Tx = known ? { ...known, name } : { ...base, id: ctx.newId(), accountId: payFrom, amount: cents, kind: "receita" };
      sets.set(x.id, x);
      t.txId = x.id;
    } else {
      const tid = ctx.newId();
      const link = { kind: "transferencia" as const, transferId: tid };
      const main: Tx = known ? { ...known, ...link, categoryId: null, name, peerAccountId: acc.id } : { ...base, ...link, id: `${tid}_c`, accountId: payFrom, peerAccountId: acc.id, amount: sign * cents };
      sets.set(main.id, main);
      sets.set(`${tid}_a`, { ...base, ...link, id: `${tid}_a`, date: main.date, accountId: acc.id, peerAccountId: payFrom, amount: -main.amount });
      t.transferId = tid;
    }
  }
  return { account: { ...acc, ...withTrades(acc, [...before.filter((x) => x.id !== t.id), t]) }, sets: [...sets.values()], dels: un.dels };
}

export function planDelete(acc: Account, tradeId: string, ctx: Pick<TradeCtx, "txs">): TradeOps {
  const un = unlink(acc.trades?.find((t) => t.id === tradeId), ctx.txs);
  return { account: { ...acc, ...withTrades(acc, (acc.trades ?? []).filter((t) => t.id !== tradeId)) }, ...un };
}
