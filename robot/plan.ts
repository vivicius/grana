// O que o robô decide fazer, sem nenhum acesso à rede (por isso dá para testar).
import type { Account, Bill, BillInstance, Category, Market, Settings, Tx } from "../src/domain/types.ts";
import { assetName, isAsset, priceOf, tickerOf } from "../src/domain/assets.ts";
import { balanceOf, monthSummary } from "../src/domain/balances.ts";
import { amountOf, chargeForBill, instancesFor, payBillTx, shouldAutoDebit } from "../src/domain/bills.ts";
import { addDays, dayLabel, daysBetween, monthName, monthOf } from "../src/domain/dates.ts";
import { limitStatus } from "../src/domain/limits.ts";
import { brl } from "../src/domain/money.ts";
import { countsForDay, DAY_LIMIT_TAG, dayBalance, dayLimitNote, dayLimitOf } from "../src/domain/daylimit.ts";
import { boletoNotice } from "../src/domain/boletos.ts";
import { boletoNote, launchNote, notificationTx } from "../src/domain/notify.ts";
import type { InboxItem, Rule } from "../src/domain/types.ts";
import type { Wanted } from "./sources.ts";
import { businessDaysBetween, dailyYield, yieldId } from "../src/domain/yields.ts";

export interface Data {
  accounts: Account[];
  txs: Tx[];
  bills: Bill[];
  billInstances: BillInstance[];
  categories: Category[];
  settings: Settings | null;
  market: Market | null;
}
export type Write = { col: "txs" | "billInstances"; data: { id: string } & Record<string, unknown> };
export interface Note {
  key: string; kind: "bills" | "limits" | "btc" | "celular"; title: string; body: string; url: string; tag: string; move?: number;
  silent?: boolean; // sem som nem vibração
  mark?: boolean; // false = não precisa lembrar que avisou (o item já sai da caixa de entrada)
}

const MAX_BACKFILL_DAYS = 10; // se o GitHub pular uns dias, o robô repõe os rendimentos que faltaram
const LATE_DAYS = 3; // a rodada das 23:40 às vezes só começa depois da meia-noite: o que venceu no fim do mês passado ainda vale

export function planDaily(d: Data, today: string, now: number): { writes: Write[]; notes: Note[] } {
  const writes: Write[] = [];
  const notes: Note[] = [];
  const accById = new Map(d.accounts.map((a) => [a.id, a]));
  const billById = new Map(d.bills.map((b) => [b.id, b]));
  let txs = d.txs;
  const addTx = (t: Tx) => { writes.push({ col: "txs", data: t as Tx & Record<string, unknown> }); txs = [...txs.filter((x) => x.id !== t.id), t]; };

  // 1) rendimento do CDI nas caixinhas, um lançamento por dia útil
  const cdi = d.market?.cdi;
  if (cdi?.dailyPct) {
    for (const a of d.accounts) {
      if (a.type !== "caixinha" || !a.cdiPct || a.archived) continue;
      const prefix = `yield_${a.id}_`;
      const last = txs.filter((t) => t.id.startsWith(prefix)).reduce((m, t) => (t.date > m ? t.date : m), a.initialDate);
      const from = last > addDays(today, -MAX_BACKFILL_DAYS) ? last : addDays(today, -MAX_BACKFILL_DAYS);
      for (const day of businessDaysBetween(from, today)) {
        const amount = dailyYield(balanceOf(a, txs, day), cdi.dailyPct, a.cdiPct);
        if (amount <= 0) continue;
        addTx({
          id: yieldId(a.id, day), date: day, amount, accountId: a.id, kind: "rendimento", categoryId: null,
          description: `Rendimento ${a.cdiPct}% do CDI`, name: "Rendimento", status: "ok", source: "robo", createdAt: now,
        });
      }
    }
  }

  // 2) criptos, ações e fundos: o saldo acompanha o preço do dia (a diferença fica registrada como ganho ou perda)
  for (const a of d.accounts) {
    if (!isAsset(a) || !a.qty || a.archived) continue;
    const price = priceOf(a, d.market)?.brl;
    if (!price) continue;
    const id = `val_${a.id}_${today}`;
    const diff = Math.round(a.qty * price * 100) - balanceOf(a, txs.filter((t) => t.id !== id), today);
    if (Math.abs(diff) < 1) continue;
    addTx({
      id, date: today, amount: diff, accountId: a.id, kind: "rendimento", categoryId: null,
      description: "Variação do preço", name: a.type === "cripto" ? `Variação do ${assetName("cripto", tickerOf(a))}` : a.type === "fundo" ? `Variação ${a.name}` : `Variação ${a.ticker}`,
      status: "ok", source: "robo", createdAt: now,
    });
  }

  // 3) contas do mês: débito automático e lembretes
  const tomorrow = addDays(today, 1);
  const lateFrom = addDays(today, -LATE_DAYS);
  const months = [...new Set([monthOf(lateFrom), monthOf(today), monthOf(tomorrow)])];
  const insts = months.flatMap((m) => instancesFor(m, d.bills, d.billInstances))
    // do mês passado, só o que venceu nestes dias (o resto já teve a vez dele)
    .filter((i) => i.month >= monthOf(today) || (i.dueDate ?? "") >= lateFrom);
  for (const inst of insts) {
    if (inst.paid) continue;
    const bill = inst.billId ? billById.get(inst.billId) : undefined;
    if (inst.billId && (!bill || !bill.active)) continue;
    const name = inst.name ?? bill?.name ?? "Conta";
    const amount = amountOf(inst, bill);
    const acc = accById.get(inst.accountId ?? bill?.accountId ?? "");
    const bal = acc ? balanceOf(acc, txs, today) : 0;
    const due = inst.dueDate ?? "";
    const late = due < today && due >= lateFrom;
    // venceu antes de a conta existir no app: o saldo do começo já conta com isso
    if (inst.month < monthOf(today) && acc && due <= acc.initialDate) continue;

    if (bill?.autoDebit && acc && due && due <= today) {
      // a cobrança já veio (notificação do banco, lançada à mão): só liga ela à conta, sem cobrar de novo
      const already = chargeForBill(inst, bill, txs, d.accounts);
      if (already) {
        addTx({ ...already, billInstanceId: inst.id });
        writes.push({ col: "billInstances", data: { ...inst, paid: true, txId: already.id, autoDebitFailed: false } });
        continue;
      }
      if (shouldAutoDebit(inst, bill, bal, today)) {
        const tx: Tx = { ...payBillTx(inst, bill, late ? due : today, now), source: "robo" };
        addTx(tx);
        writes.push({ col: "billInstances", data: { ...inst, paid: true, txId: tx.id, autoDebitFailed: false } });
        notes.push({ key: `auto_${inst.id}`, kind: "bills", title: `${name} paga`, body: `${brl(amount ?? 0)} saiu da ${acc.name} no débito automático.`, url: "./#/contas", tag: `conta_${inst.id}` });
      } else if (amount != null && !inst.autoDebitFailed) {
        writes.push({ col: "billInstances", data: { ...inst, autoDebitFailed: true } });
        notes.push({ key: `autofail_${inst.id}`, kind: "bills", title: `Sem saldo para ${name}`, body: `${due < today ? `Venceu dia ${dayLabel(due)}` : "Vence hoje"}: ${brl(amount)}. A ${acc.name} tem ${brl(bal)}. Pague e marque no app.`, url: "./#/contas", tag: `conta_${inst.id}` });
      }
      continue;
    }

    // hoje também: se a rodada de ontem atrasou para hoje, ninguém avisou ainda (quem já foi avisado não recebe de novo: a chave é a mesma)
    if (due === tomorrow || due === today) {
      if (bill?.autoDebit) {
        if (amount != null && acc && bal < amount) {
          notes.push({ key: `saldo_${inst.id}`, kind: "bills", title: `Saldo baixo para ${name}`, body: `Amanhã o débito automático tira ${brl(amount)} e a ${acc.name} tem ${brl(bal)}.`, url: "./#/contas", tag: `conta_${inst.id}` });
        }
      } else if (acc?.type !== "cartao") { // no cartão a cobrança é automática: não precisa lembrar
        notes.push({ key: `amanha_${inst.id}`, kind: "bills", title: `${name} vence ${due === today ? "hoje" : "amanhã"}`, body: amount != null ? `${brl(amount)}${acc ? ` · ${acc.name}` : ""}` : "Ainda sem valor: abra o app para preencher.", url: "./#/contas", tag: `conta_${inst.id}` });
      }
    } else if (amount == null && due && [2, 3].includes(daysBetween(today, due))) {
      notes.push({ key: `valor_${inst.id}`, kind: "bills", title: `${name}: falta o valor`, body: `Vence dia ${dayLabel(due)}. Quando a conta chegar, preencha no app.`, url: "./#/contas", tag: `conta_${inst.id}` });
    }
  }

  // 4) limites por categoria (80% e 100%)
  const month = monthOf(today);
  const spent = new Map(monthSummary(month, d.accounts, txs).byCategory.map((x) => [x.categoryId, x.amount]));
  for (const c of d.categories) {
    if (!c.limit) continue;
    const s = spent.get(c.id) ?? 0;
    const st = limitStatus(s, c.limit);
    if (st === "ok") continue;
    const pct = st === "estourou" ? 100 : 80;
    notes.push({
      key: `lim_${c.id}_${month}_${pct}`, kind: "limits", tag: `lim_${c.id}`, url: "./#/planejamento",
      title: st === "estourou" ? `${c.name}: passou do limite` : `${c.name}: 80% do limite`,
      body: `${brl(s)} de ${brl(c.limit)} em ${monthName(month)}.`,
    });
  }

  return { writes, notes };
}

/** Tudo que alguém tem e precisa de cotação, sem repetir. */
export function wantedOf(accounts: Account[]): Wanted {
  const pick = (type: Account["type"], skip = "") => [...new Set(accounts.filter((a) => a.type === type && !a.archived).map(tickerOf).filter((t) => t && t !== skip))].sort();
  return { tickers: pick("acao"), coins: pick("cripto", "BTC"), funds: pick("fundo") };
}

/** O painel de cada pessoa leva só as cotações do que é dela (o que um tem não aparece para o outro). */
export function marketFor(all: Market, accounts: Account[]): Market {
  const w = wantedOf(accounts);
  const only = <T>(o: Record<string, T> | undefined, keys: string[]) => Object.fromEntries(keys.filter((k) => o?.[k]).map((k) => [k, o![k]]));
  const { coins: _c, quotes: _q, ...rest } = all;
  return { ...rest, coins: only(all.coins, w.coins), quotes: only(all.quotes, [...w.tickers, ...w.funds]) };
}

export interface PhoneData {
  accounts: Account[]; txs: Tx[]; rules: Rule[]; categories: Category[]; inbox: InboxItem[]; settings: Settings | null;
  bills?: Bill[]; billInstances?: BillInstance[]; // a cobrança de uma conta fixa paga a conta (não vira outro gasto)
}

/** Notificações dos bancos que o celular mandou: vira lançamento, sai da caixa de entrada e avisa sem som. */
export function planPhone(d: PhoneData, today: string): { txs: Tx[]; removes: string[]; notes: Note[]; bills: BillInstance[] } {
  let txs = d.txs;
  let insts = d.billInstances ?? [];
  const out: Tx[] = [];
  const removes: string[] = [];
  const notes: Note[] = [];
  const changedBills: BillInstance[] = [];
  const items = d.inbox.filter((i) => i.type === "notificacao").sort((a, b) => a.createdAt - b.createdAt);
  for (const it of items) {
    const r = notificationTx(it, { accounts: d.accounts, rules: d.rules, categories: d.categories, txs, bills: d.bills, billInstances: insts });
    if (r.status === "revisar") {
      const url = boletoNotice(it.title ?? "", it.text ?? "") ? "./#/contas" : `./#/lancar/${encodeURIComponent(it.id)}`;
      notes.push({ key: `rev_${it.id}`, kind: "celular", silent: true, tag: `ntf_${it.id}`, url, title: "Para revisar no Grana", body: `${it.title ?? ""}: ${it.text ?? ""}`.slice(0, 200) });
      continue;
    }
    removes.push(it.id);
    if (r.status === "boleto") {
      changedBills.push(r.inst);
      insts = [...insts.filter((i) => i.id !== r.inst.id), r.inst];
      if (!r.repeated) notes.push({ key: `ok_${it.id}`, kind: "celular", silent: true, mark: false, tag: `ntf_${it.id}`, url: "./#/contas", ...boletoNote(r.inst, r.name) });
      continue;
    }
    if (r.status !== "lancar") continue;
    out.push(r.tx);
    txs = [...txs, r.tx];
    if (r.more) { out.push(...r.more); txs = [...txs, ...r.more]; } // compra parcelada: as próximas ficam previstas
    if (r.peer) { // a outra ponta: fatura no cartão, ou o Pix que saiu do outro banco seu (que já estava lançado e muda)
      const id = r.peer.id;
      const i = out.findIndex((t) => t.id === id);
      if (i >= 0) out.splice(i, 1);
      out.push(r.peer);
      txs = [...txs.filter((t) => t.id !== id), r.peer];
    }
    if (r.billPaid) {
      changedBills.push(r.billPaid);
      insts = [...insts.filter((i) => i.id !== r.billPaid!.id), r.billPaid];
    }
    const acc = d.accounts.find((a) => a.id === r.tx.accountId)?.name ?? "";
    const cat = d.categories.find((c) => c.id === r.tx.categoryId)?.name ?? null;
    notes.push({ key: `ok_${it.id}`, kind: "celular", silent: true, mark: false, tag: `ntf_${it.id}`, url: "./#/lancamentos", ...launchNote(r.tx, acc, cat, !!r.billPaid) });
  }
  const limit = dayLimitOf(d.settings?.dayLimits, today);
  const last = limit && out.filter((t) => countsForDay(t, today, limit.from, d.categories)).pop();
  if (limit && last) {
    notes.push({ key: `limite_${last.id}`, kind: "celular", silent: true, mark: false, tag: DAY_LIMIT_TAG, url: "./#/inicio", ...dayLimitNote(dayBalance(txs, today, limit.from, d.categories).spent, limit.cents) });
  }
  return { txs: out, removes, notes, bills: changedBills };
}

export function planMarketNotes(market: Market, today: string): Note[] {
  const ch = market.btc?.ch24;
  if (ch == null) return [];
  const pct = Math.abs(ch).toFixed(1).replace(".", ",");
  return [{
    key: `btc_${today}`, kind: "btc", tag: "btc", url: "./#/mercado", move: Math.abs(ch),
    title: `Bitcoin ${ch > 0 ? "subiu" : "caiu"} ${pct}% em 24h`,
    body: `Agora US$ ${Math.round(market.btc!.usd).toLocaleString("pt-BR")}. Só informação, não é recomendação.`,
  }];
}

/** Filtra pelo que ele quer receber e pelo que já foi avisado. */
export function pickNotes(notes: Note[], settings: Settings | null): Note[] {
  const n = settings?.notify ?? { bills: true, limits: true, btcMovePct: 8 };
  const done = settings?.notified ?? {};
  return notes.filter((x) => {
    if (done[x.key]) return false;
    if (x.kind === "celular") return true;
    if (x.kind === "bills") return n.bills;
    if (x.kind === "limits") return n.limits;
    return n.btcMovePct != null && (x.move ?? 0) >= n.btcMovePct;
  });
}

/** Marca como avisado e esquece marcas com mais de 60 dias. */
export function markNotified(prev: Record<string, number> | undefined, keys: string[], now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, t] of Object.entries(prev ?? {})) if (now - t < 60 * 86400000) out[k] = t;
  for (const k of keys) out[k] = now;
  return out;
}
