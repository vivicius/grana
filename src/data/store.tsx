// Estado do app: tudo que vem do banco + números derivados + ações. Nenhum saldo é gravado.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isAsset, priceOf, tickerOf } from "../domain/assets.ts";
import { balanceOf, marketValue } from "../domain/balances.ts";
import { billTxId, chargeForBill, payBillTx } from "../domain/bills.ts";
import { addMonths, today as todayFn } from "../domain/dates.ts";
import { finalizeImport } from "../domain/importer.ts";
import { splitCents } from "../domain/money.ts";
import { planDelete, planSave, type TradeOps } from "../domain/tradeplan.ts";
import { tracked } from "../domain/trades.ts";
import type {
  Account, Bill, BillInstance, Category, InboxItem, Market, Rule, Settings, Shortcut, Trade, Tx, TxKind, TxSource,
} from "../domain/types.ts";
import { type LivePrice, useLivePrices } from "./live.ts";
import type { Col, Op, Repo, Row, SyncState } from "./repo.ts";
import type { ParsedBackup } from "./backup.ts";
import { seedRows } from "./seed.ts";

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);

interface Collections {
  accounts: Account[]; txs: Tx[]; categories: Category[]; bills: Bill[]; billInstances: BillInstance[];
  rules: Rule[]; shortcuts: Shortcut[]; inbox: InboxItem[];
}

export interface NewTx {
  date: string;
  amount: number; // com sinal: negativo = gasto
  accountId: string;
  kind: Extract<TxKind, "despesa" | "receita">;
  categoryId: string | null;
  name: string;
  note?: string;
  installments?: number;
  source?: TxSource;
}

export interface Store extends Collections {
  ready: boolean;
  mode: Repo["kind"];
  today: string;
  settings: Settings;
  market: Market | null; // o que o robô trouxe
  prices: Market | null; // o mesmo, com as criptos ao vivo
  advanced: boolean; // modo avançado (Ajustes > Geral)
  gmail: boolean; // boletos e extratos do Gmail (só quem tem a tarefa do Claude)
  who: string | null; // primeiro nome da conta Google
  sync: SyncState;
  btc: LivePrice | null; // ao vivo (ou a última cotação do robô)
  accById: Map<string, Account>;
  catById: Map<string, Category>;
  billById: Map<string, Bill>;
  balance: (accountId: string) => number;
  value: (accountId: string) => number; // valor de mercado
  totals: { assets: number; cardDebt: number; net: number };
  // ações (todas aplicam na hora e sincronizam sozinhas)
  addTx: (t: NewTx) => string[];
  saveTx: (t: Tx) => void;
  deleteTx: (t: Tx) => void;
  transfer: (a: { from: string; to: string; amount: number; date: string; name?: string; invoiceMonth?: string }) => string[];
  /** Marca/desmarca. Ao marcar, devolve o lançamento que já existia e virou o pagamento (ex.: veio da notificação). */
  toggleBill: (inst: BillInstance, bill: Bill | undefined, amount?: number | null, by?: "pai" | "fora") => Tx | null;
  setBillAmount: (inst: BillInstance, amount: number | null) => void;
  updateValue: (acc: Account, newValue: number) => void;
  /** Lança ou muda uma compra/venda. `payFrom` = conta de onde saiu o dinheiro. Devolve o desfazer. */
  saveTrade: (acc: Account, trade: Trade, payFrom: string | null, openingQty?: number | null) => () => void;
  deleteTrade: (acc: Account, tradeId: string) => () => void;
  importTxs: (chosen: Tx[], projections: Tx[], rules: Rule[]) => void;
  upsert: <T extends { id: string }>(col: Col, row: T) => void;
  patch: (col: Col, id: string, data: Record<string, unknown>) => void;
  remove: (col: Col, id: string) => void;
  removeIds: (col: Col, ids: string[]) => void;
  setSettings: (s: Partial<Settings>) => void;
  /** Backup ou arquivo inicial: acrescenta/atualiza pelos ids, não apaga nada. */
  restore: (b: ParsedBackup) => void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore fora do StoreProvider");
  return s;
}

const EMPTY: Collections = { accounts: [], txs: [], categories: [], bills: [], billInstances: [], rules: [], shortcuts: [], inbox: [] };
const byOrder = <T extends { order: number }>(xs: T[]) => [...xs].sort((a, b) => a.order - b.order);

export function StoreProvider({ repo, seed, name, children }: { repo: Repo; seed: boolean; name?: string | null; children: ReactNode }) {
  const [cols, setCols] = useState<Collections>(EMPTY);
  const [settings, setSettingsState] = useState<Settings>({ theme: "auto" });
  const [market, setMarket] = useState<Market | null>(null);
  const [sync, setSync] = useState<SyncState>({ online: true, pending: 0, error: null });
  const [ready, setReady] = useState(false);
  const [today, setToday] = useState(todayFn());
  const seeded = useRef(false);

  useEffect(() => {
    const stop = repo.start({
      rows: (col, rows) => setCols((c) => ({ ...c, [col]: col === "txs" ? sortTxs(rows as unknown as Tx[]) : rows })),
      settings: (s) => setSettingsState((prev) => ({ ...prev, ...(s ?? {}) } as Settings)),
      market: (m) => setMarket(m as Market | null),
      status: setSync,
      ready: () => setReady(true),
    });
    return stop;
  }, [repo]);

  // semeia uma vez (o App só pede quando o servidor confirmou que não há dados)
  useEffect(() => {
    if (!ready || !seed || seeded.current) return;
    seeded.current = true;
    const rows = seedRows();
    const ops: Op[] = (Object.keys(rows) as Col[]).flatMap((col) => (rows[col] ?? []).map((row) => ({ op: "set" as const, col, row })));
    ops.push({ op: "settings", data: { seededAt: Date.now(), theme: "auto" } });
    repo.write(ops);
  }, [ready, seed, repo]);

  // ajustes de nome pedidos depois: só mexem se o nome ainda for o antigo (se você mudou, fica o seu)
  useEffect(() => {
    if (!ready) return;
    const old = cols.categories.find((c) => c.id === "seed_cat_uber" && c.name === "Uber e táxi");
    if (old) repo.write([{ op: "set", col: "categories", row: { ...old, name: "Uber" } }]);
  }, [ready, cols.categories, repo]);

  useEffect(() => {
    const t = setInterval(() => setToday(todayFn()), 60_000);
    return () => clearInterval(t);
  }, []);

  const coins = useMemo(() => [...new Set(cols.accounts.filter((a) => a.type === "cripto" && !a.archived).map(tickerOf))].sort(), [cols.accounts]);
  const live = useLivePrices(coins, ready);
  const btc = useMemo<LivePrice | null>(() => {
    const b = live.BTC;
    if (b?.usd) return { ...b, brl: b.brl ?? (market?.usdbrl ? b.usd * market.usdbrl : null) };
    return market?.btc ? { usd: market.btc.usd, brl: market.btc.brl, ch24: market.btc.ch24, at: market.updatedAt } : null;
  }, [live, market]);
  const prices = useMemo<Market | null>(() => {
    const more = Object.fromEntries(Object.entries(live).flatMap(([k, p]) => {
      const brl = p.brl ?? (market?.usdbrl ? p.usd * market.usdbrl : null);
      return k !== "BTC" && brl ? [[k, { usd: p.usd, brl, ch24: p.ch24, at: p.at }]] : [];
    }));
    if (!btc?.brl && !Object.keys(more).length) return market;
    return {
      ...(market ?? { updatedAt: 0 }),
      ...(btc?.brl ? { btc: { ...(market?.btc ?? { ch24: 0 }), usd: btc.usd, brl: btc.brl, ch24: btc.ch24 } } : {}),
      coins: { ...(market?.coins ?? {}), ...more },
    };
  }, [live, market, btc]);

  const derived = useMemo(() => {
    const accById = new Map(cols.accounts.map((a) => [a.id, a]));
    const catById = new Map(cols.categories.map((c) => [c.id, c]));
    const billById = new Map(cols.bills.map((b) => [b.id, b]));
    const bal = new Map<string, number>();
    for (const a of cols.accounts) bal.set(a.id, balanceOf(a, cols.txs, today));
    return { accById, catById, billById, bal };
  }, [cols.accounts, cols.categories, cols.bills, cols.txs, today]);

  // o preço muda toda hora; os saldos, não: contas separadas
  const worth = useMemo(() => {
    const val = new Map<string, number>();
    let assets = 0, cardDebt = 0;
    for (const a of cols.accounts) {
      if (a.archived) continue;
      const v = marketValue(a, derived.bal.get(a.id) ?? 0, prices);
      val.set(a.id, v);
      if (a.type === "cartao") cardDebt += Math.max(0, -v);
      else assets += v;
    }
    return { val, totals: { assets, cardDebt, net: assets - cardDebt } };
  }, [cols.accounts, derived, prices]);

  // cripto, ação ou fundo sem quantidade: deduz uma vez pelo valor informado ÷ cotação do momento
  useEffect(() => {
    if (!ready) return;
    for (const a of cols.accounts) {
      if (a.qty != null || !isAsset(a) || tracked(a)) continue;
      const bal = derived.bal.get(a.id) ?? 0;
      const p = priceOf(a, prices);
      if (p && bal > 0) repo.write([{ op: "patch", col: "accounts", id: a.id, data: { qty: +(bal / 100 / p.brl).toFixed(8) } }]);
    }
  }, [ready, cols.accounts, prices, derived.bal, repo]);

  const store = useMemo<Store>(() => {
    const w = (ops: Op[]) => repo.write(ops);
    const set = <T extends { id: string }>(col: Col, row: T): Op => ({ op: "set", col, row: row as unknown as Row });
    const now = () => Date.now();

    const addTx: Store["addTx"] = (t) => {
      const base = { accountId: t.accountId, kind: t.kind, categoryId: t.categoryId, status: "ok" as const, source: t.source ?? "manual", createdAt: now(), ...(t.note ? { note: t.note } : {}) };
      const n = t.installments ?? 1;
      if (n > 1) {
        const group = newId();
        const parts = splitCents(t.amount, n);
        const txs: Tx[] = parts.map((amount, i) => ({
          ...base, id: `man_${group}_${i + 1}`, date: addMonths(t.date, i), amount, name: t.name,
          description: `${t.name} - Parcela ${i + 1}/${n}`, status: i === 0 ? "ok" : "previsto",
          installment: { group, n: i + 1, total: n },
        }));
        w(txs.map((x) => set("txs", x)));
        return txs.map((x) => x.id);
      }
      const tx: Tx = { ...base, id: newId(), date: t.date, amount: t.amount, name: t.name, description: t.name };
      w([set("txs", tx)]);
      return [tx.id];
    };

    const transfer: Store["transfer"] = ({ from, to, amount, date, name, invoiceMonth }) => {
      const tid = newId();
      const toAcc = derived.accById.get(to);
      const label = name ?? (toAcc?.type === "cartao" ? "Pagamento da fatura" : `Transferência`);
      const common = { date, kind: "transferencia" as const, categoryId: null, name: label, description: label, status: "ok" as const, source: "manual" as const, transferId: tid, createdAt: now() };
      const a: Tx = { ...common, id: `${tid}_s`, accountId: from, peerAccountId: to, amount: -Math.abs(amount) };
      const b: Tx = { ...common, id: `${tid}_e`, accountId: to, peerAccountId: from, amount: Math.abs(amount), ...(invoiceMonth ? { invoiceMonth } : {}) };
      w([set("txs", a), set("txs", b)]);
      return [a.id, b.id];
    };

    const peerOf = (t: Tx) => (t.transferId ? cols.txs.find((x) => x.transferId === t.transferId && x.id !== t.id) : undefined);

    const saveTx: Store["saveTx"] = (t) => {
      const ops: Op[] = [set("txs", t)];
      const peer = peerOf(t);
      if (peer) {
        // a outra ponta acompanha: mesma data e valor, e as contas trocadas (se mudou de conta, a fatura é recalculada)
        const acc = t.peerAccountId ?? peer.accountId;
        const moved = acc !== peer.accountId;
        ops.push(set("txs", { ...peer, date: t.date, amount: -t.amount, name: t.name, description: t.description,
          accountId: acc, peerAccountId: t.accountId, ...(moved ? { invoiceMonth: undefined } : {}) }));
      }
      w(ops);
    };

    const deleteTx: Store["deleteTx"] = (t) => {
      const ops: Op[] = [{ op: "del", col: "txs", id: t.id }];
      const peer = peerOf(t);
      if (peer) ops.push({ op: "del", col: "txs", id: peer.id });
      if (t.billInstanceId) ops.push({ op: "patch", col: "billInstances", id: t.billInstanceId, data: { paid: false, txId: null } });
      w(ops);
    };

    const instRow = (inst: BillInstance) => {
      const saved = cols.billInstances.find((i) => i.id === inst.id);
      return { ...(saved ?? {}), ...inst };
    };

    const toggleBill: Store["toggleBill"] = (inst, bill, amount, by) => {
      if (inst.paid) {
        const ops: Op[] = [set("billInstances", { ...instRow(inst), paid: false, txId: null, paidBy: null })];
        if (!inst.paidBy) {
          const txId = inst.txId ?? billTxId(inst.id);
          const own = cols.txs.find((t) => t.id === txId);
          // o pagamento veio de fora (notificação, lançado à mão): o gasto aconteceu, então fica; só deixa de ser desta conta
          if (own && txId !== billTxId(inst.id)) ops.push(set("txs", { ...own, billInstanceId: undefined }));
          else ops.unshift({ op: "del", col: "txs", id: txId });
        }
        w(ops);
        return null;
      }
      const withAmount = amount != null ? { ...inst, amount } : inst;
      // pago pelo pai (ou antes, por outro lugar): fica paga, mas nada sai do seu saldo
      if (by) { w([set("billInstances", { ...instRow(withAmount), paid: true, txId: null, paidBy: by, autoDebitFailed: false })]); return null; }
      // a cobrança já está lançada (veio pela notificação do banco): ela vira o pagamento, sem lançar de novo
      const already = chargeForBill(withAmount, bill, cols.txs, cols.accounts);
      if (already) {
        const fromPhone = already.source === "notificacao"; // nome e categoria automáticos: ficam os da conta
        const linked: Tx = {
          ...already, billInstanceId: inst.id,
          ...(fromPhone ? { name: inst.name ?? bill?.name ?? already.name } : {}),
          categoryId: (fromPhone ? inst.categoryId ?? bill?.categoryId : null) ?? already.categoryId ?? inst.categoryId ?? bill?.categoryId ?? null,
        };
        w([set("txs", linked), set("billInstances", { ...instRow(withAmount), paid: true, txId: linked.id, autoDebitFailed: false })]);
        return linked;
      }
      const tx = payBillTx(withAmount, bill, today, now());
      w([set("txs", tx), set("billInstances", { ...instRow(withAmount), paid: true, txId: tx.id, autoDebitFailed: false })]);
      return null;
    };

    const setBillAmount: Store["setBillAmount"] = (inst, amount) => {
      const ops: Op[] = [set("billInstances", { ...instRow(inst), amount })];
      // já paga: corrige o lançamento junto
      if (inst.paid && !inst.paidBy && amount != null) {
        const t = cols.txs.find((x) => x.id === (inst.txId ?? billTxId(inst.id)));
        if (t) ops.push(set("txs", { ...t, amount: -Math.abs(amount) }));
      }
      w(ops);
    };

    const updateValue: Store["updateValue"] = (acc, newValue) => {
      const id = `val_${acc.id}_${today}`;
      const prev = cols.txs.find((t) => t.id === id);
      const bal = (derived.bal.get(acc.id) ?? 0) - (prev?.amount ?? 0);
      const diff = newValue - bal;
      if (diff === 0) {
        if (prev) w([{ op: "del", col: "txs", id }]);
        return;
      }
      const name = diff > 0 ? "Valorização" : "Desvalorização";
      w([set("txs", {
        id, date: today, amount: diff, accountId: acc.id, kind: "rendimento", categoryId: null, name, description: `${name} (valor atualizado à mão)`,
        status: "ok", source: "manual", createdAt: now(),
      } satisfies Tx)]);
    };

    /** Grava a compra/venda e devolve como desfazer (volta a conta e os lançamentos como estavam). */
    const applyTrade = (acc: Account, o: TradeOps): (() => void) => {
      const was = derived.accById.get(acc.id);
      const txWas = (id: string) => cols.txs.find((t) => t.id === id);
      w([set("accounts", o.account), ...o.sets.map((t) => set("txs", t)), ...o.dels.map((id): Op => ({ op: "del", col: "txs", id }))]);
      return () => w([
        was ? set("accounts", was) : { op: "del", col: "accounts", id: acc.id },
        ...[...o.sets.map((t) => t.id), ...o.dels].map((id): Op => { const t = txWas(id); return t ? set("txs", t) : { op: "del", col: "txs", id }; }),
      ]);
    };
    const saveTrade: Store["saveTrade"] = (acc, trade, payFrom, openingQty) =>
      applyTrade(acc, planSave(acc, trade, payFrom, { txs: cols.txs, accounts: cols.accounts, today, now: now(), newId }, openingQty));
    const deleteTrade: Store["deleteTrade"] = (acc, id) => applyTrade(acc, planDelete(acc, id, { txs: cols.txs }));

    const importTxs: Store["importTxs"] = (chosen, projections, rules) => {
      const all = finalizeImport(chosen, projections);
      w([...all.map((t) => set("txs", t)), ...rules.map((r) => set("rules", r))]);
    };

    return {
      ...cols,
      accounts: byOrder(cols.accounts),
      categories: byOrder(cols.categories),
      shortcuts: byOrder(cols.shortcuts),
      ready, mode: repo.kind, today, settings, market, prices, sync, btc,
      advanced: settings.mode === "avancado",
      gmail: !!settings.gmail || cols.inbox.some((i) => i.type !== "notificacao") || cols.billInstances.some((i) => i.source === "claude"),
      who: name?.trim().split(/\s+/)[0] || null,
      accById: derived.accById, catById: derived.catById, billById: derived.billById,
      balance: (id) => derived.bal.get(id) ?? 0,
      value: (id) => worth.val.get(id) ?? derived.bal.get(id) ?? 0,
      totals: worth.totals,
      addTx, saveTx, deleteTx, transfer, toggleBill, setBillAmount, updateValue, saveTrade, deleteTrade, importTxs,
      upsert: (col, row) => w([set(col, row)]),
      patch: (col, id, data) => w([{ op: "patch", col, id, data }]),
      remove: (col, id) => w([{ op: "del", col, id }]),
      removeIds: (col, ids) => w(ids.map((id) => ({ op: "del" as const, col, id }))),
      setSettings: (s) => w([{ op: "settings", data: s as Record<string, unknown> }]),
      restore: (b) => {
        const ops: Op[] = (Object.keys(b.rows) as Col[]).flatMap((col) => (b.rows[col] ?? []).map((row) => ({ op: "set" as const, col, row })));
        if (Object.keys(b.settings).length) ops.push({ op: "settings", data: b.settings as Record<string, unknown> });
        w(ops);
      },
    };
  }, [cols, ready, repo, today, settings, market, prices, sync, btc, derived, worth, name]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

function sortTxs(txs: Tx[]): Tx[] {
  return [...txs].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

