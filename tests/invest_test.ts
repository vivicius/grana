import { assertEquals } from "jsr:@std/assert@1";
import { assetPerf, investedForGain, netFlows, yieldByMonth } from "../src/domain/invest.ts";
import type { Account, Tx } from "../src/domain/types.ts";

const cx: Account = { id: "cx", name: "Caixinha", type: "caixinha", icon: "PiggyBank", color: "menta", initial: 100000, initialDate: "2026-11-14", order: 0, cdiPct: 100 };
const tx = (id: string, date: string, amount: number, kind: Tx["kind"]): Tx =>
  ({ id, date, amount, accountId: "cx", kind, categoryId: null, description: id, name: id, status: "ok", source: "manual", createdAt: 0 });

Deno.test("lucro = vale hoje − o que entrou; aporte não é lucro", () => {
  const txs = [tx("a", "2026-11-20", 50000, "transferencia"), tx("r1", "2026-11-30", 900, "rendimento"), tx("r2", "2026-12-10", 1200, "rendimento"), tx("s", "2026-12-12", -20000, "transferencia")];
  const value = 100000 + 50000 + 900 + 1200 - 20000;
  assertEquals(netFlows(cx, txs), 30000);
  const p = assetPerf(cx, txs, value, "2026-12-15");
  assertEquals([p.invested, p.gain, p.sinceStart], [130000, 2100, true]);
  assertEquals(p.monthGain, 1200); // dezembro: só o rendimento, o resgate não conta
  assertEquals(yieldByMonth([cx], txs, ["2026-11", "2026-12"]), [900, 1200]);
});

Deno.test("com o valor investido informado, o lucro conta desde a compra", () => {
  const acao: Account = { ...cx, id: "cx", type: "acao", ticker: "X", qty: 10, initial: 90000, invested: 80000, initialDate: "2026-12-14" };
  const p = assetPerf(acao, [], 95000, "2026-12-15");
  assertEquals([p.gain, p.monthGain, p.sinceStart], [15000, 5000, false]); // mês: desde o começo do app (14/12)
  assertEquals(Math.round(p.gainPct! * 1000), 188);
});

Deno.test("ação de antes do mês: lucro do mês fica sem saber", () => {
  const acao: Account = { ...cx, type: "acao", ticker: "X", qty: 10, initialDate: "2026-10-01" };
  assertEquals(assetPerf(acao, [], 95000, "2026-12-15").monthGain, null);
});

Deno.test("informar o prejuízo do app do banco: o lucro passa a ser ele, com aportes depois contando certo", () => {
  const btc: Account = { ...cx, id: "cx", type: "cripto", qty: 0.01, initial: 219000, initialDate: "2026-12-01" };
  const txs = [tx("a", "2026-12-05", 10000, "transferencia")]; // guardou R$ 100 depois do começo
  const value = 275000;
  const inv = investedForGain(btc, txs, value, -67300, "2026-12-20");
  const p = assetPerf({ ...btc, invested: inv }, txs, value, "2026-12-20");
  assertEquals([p.gain, p.sinceStart], [-67300, false]);
});
