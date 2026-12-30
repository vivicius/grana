import { assertEquals } from "jsr:@std/assert@1";
import { parseDay, parsePasted, planPaste, tradesCsv } from "../src/domain/tradesheet.ts";
import { position, withTrades } from "../src/domain/trades.ts";
import type { Account } from "../src/domain/types.ts";

const T = "2026-12-20";
const make = (g: { type: string; ticker: string; name: string }, name: string | undefined, bank: string | undefined, date: string, i: number) =>
  ({ id: `n${i}`, name: name ?? g.name, type: g.type, ticker: g.ticker, bank, icon: "Coins", color: "azul", initial: 0, initialDate: date, order: i }) as Account;
let k = 0;
const plan = (text: string, accs: Account[] = []) => planPaste(parsePasted(text, T), accs, make, (a) => [...(a.trades ?? [])], (a, ts) => ({ ...a, ...withTrades(a, ts) }), () => `x${++k}`);

Deno.test("cola do Excel com cabeçalho, em qualquer ordem de colunas", () => {
  const r = parsePasted("Moeda\tData\tQtde\tPreço\tValor total\tCorretora\nBTC\t05/03/2024\t0,01\tR$ 340.000,00\tR$ 3.400,00\tBinance\nETH\t6/3/24\t0,5\t18.000,00\t\tNubank", T);
  assertEquals(r.map((x) => [x.guess?.ticker, x.trade?.date, x.trade?.side, x.trade?.qty, x.trade?.total, x.bank]), [["BTC", "2024-03-05", "compra", 0.01, 340000, "binance"], ["ETH", "2024-03-06", "compra", 0.5, 900000, "nubank"]]);
});

Deno.test("sem cabeçalho também entende; o que não dá para ler diz por quê", () => {
  const r = parsePasted("10/01/2025;Venda;PETR4;100;38,50;3850,00\n10/01/2025;Compra;SOL;2;1500\nxx;ETH;1;2\n10/01/2025;Compra;ETH;;", T);
  assertEquals(r.slice(0, 2).map((x) => [x.guess?.ticker, x.trade?.side, x.trade?.qty, x.trade?.total]), [["PETR4", "venda", 100, 385000], ["SOL", "compra", 2, 150000]]);
  assertEquals(r.slice(2).map((x) => x.error), ["não achei a data", "falta a quantidade"]);
  assertEquals([parseDay("31/02/2024"), parseDay("2024-01-05"), parseDay("5.1.24")], [null, "2024-01-05", "2024-01-05"]);
});

Deno.test("baixar e colar de volta não duplica nada", () => {
  const a = plan("Data;Ativo;Operação;Quantidade;Total;Taxa;Onde\n01/02/2025;ETH;Compra;1;10000;5;Binance\n01/03/2025;ETH;Venda;0,25;3000;;Binance\n01/02/2025;ETH;Compra;1;9000;;Ledger");
  assertEquals([a.added, a.accounts.length, a.accounts.map((x) => x.qty)], [3, 2, [0.75, 1]]);
  assertEquals(position(a.accounts[0].trades).cost, 750375);
  const again = plan(tradesCsv(a.accounts), a.accounts);
  assertEquals([again.added, again.repeated], [0, 3]);
});

Deno.test("cola do Excel com 1.500 no total: mil e quinhentos reais, sem mexer na quantidade de cripto", () => {
  const [eth, acao] = parsePasted("Data\tAtivo\tQuantidade\tTotal\n10/12/2026\tETH\t0.125\t1.500\n10/12/2026\tPETR4\t1.500\t45.000", "2026-12-20");
  assertEquals([eth.trade?.qty, eth.trade?.total], [0.125, 150000]);
  assertEquals([acao.trade?.qty, acao.trade?.total], [1500, 4500000]);
});
