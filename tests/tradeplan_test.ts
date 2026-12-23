import { assertEquals } from "jsr:@std/assert@1";
import { balanceOf } from "../src/domain/balances.ts";
import { paidFrom, planDelete, planSave, tradeOfTx } from "../src/domain/tradeplan.ts";
import { position } from "../src/domain/trades.ts";
import type { Account, Trade, Tx } from "../src/domain/types.ts";

const conta: Account = { id: "c", name: "Conta", type: "conta", icon: "Bank", color: "azul", initial: 1000000, initialDate: "2026-12-01", order: 0 };
const btc: Account = { ...conta, id: "b", name: "Bitcoin", type: "cripto", initial: 219000, qty: 0.01, invested: 280000 };
const eth: Account = { ...conta, id: "e", name: "Ethereum", type: "cripto", ticker: "ETH", initial: 0 };
let n = 0;
const ctx = (txs: Tx[]) => ({ txs, accounts: [conta, btc, eth], today: "2026-12-20", now: 1, newId: () => `id${++n}` });
const buy: Trade = { id: "t1", side: "compra", date: "2026-12-20", qty: 0.5, total: 420000, fee: 1000 };
const apply = (txs: Tx[], o: { sets: Tx[]; dels: string[] }) => [...txs.filter((t) => !o.dels.includes(t.id) && !o.sets.some((s) => s.id === t.id)), ...o.sets];

Deno.test("compra com o dinheiro da conta: sai da conta com a taxa e não vira gasto", () => {
  const o = planSave(eth, buy, "c", ctx([]));
  assertEquals(o.sets.map((t) => [t.accountId, t.amount, t.kind, t.name]), [["c", -421000, "transferencia", "Compra de Ethereum"], ["e", 421000, "transferencia", "Compra de Ethereum"]]);
  assertEquals([balanceOf(conta, o.sets), balanceOf(o.account, o.sets), o.account.qty], [579000, 421000, 0.5]);
  assertEquals([paidFrom(o.account.trades![0], "e", o.sets), tradeOfTx(o.sets[0], [conta, o.account])?.trade.id], ["c", "t1"]);
  // sem mexer no saldo (compra antiga)
  assertEquals(planSave(eth, buy, null, ctx([])).sets, []);
});

Deno.test("mudar o valor troca a transferência; apagar desfaz tudo", () => {
  const a = planSave(eth, buy, "c", ctx([]));
  const b = planSave(a.account, { ...a.account.trades![0], total: 300000 }, "c", ctx(a.sets));
  const txs = apply(a.sets, b);
  assertEquals([txs.length, balanceOf(conta, txs), position(b.account.trades).cost], [2, 699000, 301000]);
  const c = planDelete(b.account, "t1", { txs });
  assertEquals([apply(txs, c).length, c.account.qty, c.account.trades], [0, 0, []]);
});

Deno.test("o Pix que o banco avisou vira o pagamento, e volta a ser gasto se a compra for apagada", () => {
  const pix: Tx = { id: "ntf_9", date: "2026-12-19", amount: -421000, accountId: "c", kind: "despesa", categoryId: "x", description: "Pix enviado · ...", name: "Corretora", status: "ok", source: "notificacao", createdAt: 0 };
  const a = planSave(eth, buy, "c", ctx([pix]));
  const txs = apply([pix], a);
  assertEquals([txs.length, balanceOf(conta, txs), txs.find((t) => t.id === "ntf_9")?.kind], [2, 579000, "transferencia"]);
  const back = apply(txs, planDelete(a.account, "t1", { txs }));
  assertEquals(back.map((t) => [t.id, t.kind, t.transferId]), [["ntf_9", "despesa", undefined]]);
});

Deno.test("comprar mais de um ativo que já existia guarda a posição antiga, sem falso prejuízo", () => {
  const antes: Tx[] = [{ id: "tr", date: "2026-12-10", amount: 20000, accountId: "b", kind: "transferencia", categoryId: null, description: "", name: "", status: "ok", source: "manual", createdAt: 0 },
    { id: "val", date: "2026-12-11", amount: 5000, accountId: "b", kind: "rendimento", categoryId: null, description: "", name: "", status: "ok", source: "manual", createdAt: 0 }];
  const o = planSave(btc, { id: "n", side: "compra", date: "2026-12-20", qty: 0.01, total: 250000 }, null, ctx(antes));
  const p = position(o.account.trades);
  assertEquals([o.account.qty, p.cost, o.account.trades!.length], [0.02, 550000, 2]); // 2.800 + 200 + 2.500
  assertEquals(balanceOf(o.account, antes), balanceOf(btc, antes) + 250000); // o histórico não muda de lugar
});

Deno.test("dividendo entra na conta como entrada e não mexe no preço médio", () => {
  const petr: Account = { ...eth, id: "p", name: "Petrobras", type: "acao", ticker: "PETR4" };
  const a = planSave(petr, { id: "d", side: "rendimento", date: "2026-12-20", qty: 0, total: 5000 }, "c", ctx([]));
  assertEquals(a.sets.map((t) => [t.kind, t.amount, t.name]), [["receita", 5000, "Rendimento de PETR4"]]);
  assertEquals([a.account.qty, position(a.account.trades).income], [0, 5000]);
});
