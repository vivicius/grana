import { assertEquals, assertAlmostEquals } from "jsr:@std/assert@1";
import { guessAsset, priceOf, validCnpj } from "../src/domain/assets.ts";
import { balanceOf, marketValue } from "../src/domain/balances.ts";
import { assetPerf } from "../src/domain/invest.ts";
import { openingTrade, parseQty, paymentOf, position, priceFmt, qtyInput, tradeGain, withTrades } from "../src/domain/trades.ts";
import type { Account, Market, Trade, Tx } from "../src/domain/types.ts";

const t = (id: string, side: Trade["side"], date: string, qty: number, total: number, fee?: number): Trade => ({ id, side, date, qty, total, ...(fee ? { fee } : {}) });
const eth: Account = { id: "eth", name: "Ethereum", type: "cripto", ticker: "ETH", icon: "Coins", color: "lilas", initial: 0, initialDate: "2026-12-01", order: 0 };
const market: Market = { updatedAt: 0, btc: { usd: 50000, brl: 250000, ch24: 1 }, coins: { ETH: { usd: 2000, brl: 10000, ch24: -2, at: 0 } }, quotes: { PETR4: { price: 40, ch: 1, at: 0 } } };

Deno.test("preço médio com taxa, venda parcial e lucro realizado", () => {
  const p = position([t("v", "venda", "2026-03-01", 0.5, 600000), t("a", "compra", "2026-01-10", 1, 800000, 2000), t("b", "compra", "2026-02-10", 1, 1000000)]);
  assertEquals([p.qty, p.cost, p.realized, p.bought, p.fees, p.first, p.oversold], [1.5, 1351500, 149500, 1802000, 2000, "2026-01-10", false]);
  assertAlmostEquals(p.avg, 9010, 0.01); // a venda não muda o preço médio
  assertEquals(p.rows.map((r) => r.trade.id), ["a", "b", "v"]);
});

Deno.test("vender tudo zera; vender mais do que tem avisa; dividendo e bônus não mexem no custo", () => {
  const all = position([t("a", "compra", "2026-01-01", 0.3, 30000), t("b", "compra", "2026-01-02", 0.1, 10000), t("v", "venda", "2026-01-03", 0.4, 50000)]);
  assertEquals([all.qty, all.cost, all.realized], [0, 0, 10000]);
  assertEquals(position([t("a", "compra", "2026-01-01", 1, 100), t("v", "venda", "2026-01-02", 2, 500)]).oversold, true);
  const p = position([t("a", "compra", "2026-01-01", 10, 100000), t("d", "rendimento", "2026-02-01", 0, 800), t("g", "ganho", "2026-02-02", 10, 0)]);
  assertEquals([p.qty, p.cost, p.income, p.avg], [20, 100000, 800, 50]);
});

Deno.test("saldo e valor: com compras, a transferência não soma de novo e a cotação manda", () => {
  const a: Account = { ...eth, ...withTrades(eth, [t("a", "compra", "2025-06-01", 2, 1500000)]) };
  assertEquals([a.qty, a.initialDate], [2, "2025-06-01"]);
  const tx = (id: string, kind: Tx["kind"], amount: number): Tx => ({ id, date: "2026-12-10", amount, accountId: "eth", kind, categoryId: null, description: "", name: "", status: "ok", source: "manual", createdAt: 0 });
  assertEquals(balanceOf(a, [tx("tr", "transferencia", 1500000), tx("val", "rendimento", 500000)]), 2000000);
  assertEquals(balanceOf(a, [], "2025-05-31"), 0);
  assertEquals(marketValue(a, 1, market), 2000000);
  assertEquals(marketValue(a, 1500000, null), 1500000); // sem cotação ainda: vale o que custou
  const perf = assetPerf(a, [], 2000000, "2026-12-20");
  assertEquals([perf.invested, perf.gain, perf.sinceStart], [1500000, 500000, false]);
  assertEquals(marketValue({ ...a, qty: 0 }, 99, market), 0);
});

Deno.test("quem já tinha o ativo não perde nada ao lançar a primeira compra", () => {
  const btc: Account = { ...eth, id: "btc", type: "cripto", ticker: undefined, qty: 0.01, initial: 219000 };
  const o = openingTrade(btc, 340000, 219000)!;
  const a: Account = { ...btc, ...withTrades(btc, [o, t("n", "compra", "2026-12-20", 0.01, 250000)]) };
  assertEquals([a.qty, position(a.trades).cost, balanceOf(a, [])], [0.02, 590000, 469000]); // o saldo parte do que já estava no histórico
  assertEquals(openingTrade(a, 1, 1), null);
});

Deno.test("acha o que é pelo código, nome ou CNPJ", () => {
  const g = (s: string) => { const x = guessAsset(s); return x && [x.type, x.ticker, x.sure]; };
  assertEquals([g("eth"), g("Ethereum"), g("petr4"), g("HGLG11"), g("ABCD3"), g("BTC - Bitcoin"), g("XYZ")],
    [["cripto", "ETH", true], ["cripto", "ETH", true], ["acao", "PETR4", true], ["acao", "HGLG11", true], ["acao", "ABCD3", true], ["cripto", "BTC", true], ["cripto", "XYZ", false]]);
  assertEquals([validCnpj("11.222.333/0001-81"), validCnpj("11.222.333/0001-82"), g("11.222.333/0001-81")], [true, false, ["fundo", "11222333000181", true]]);
  assertEquals([g(""), g("uma coisa qualquer comprida")], [null, null]);
  assertEquals([priceOf(eth, market)?.brl, priceOf({ type: "cripto" }, market)?.brl, priceOf({ type: "acao", ticker: "PETR4" }, market)?.brl, priceOf({ type: "acao", ticker: "VALE3" }, market)], [10000, 250000, 40, null]);
});

Deno.test("números com vírgula e preços pequenos", () => {
  assertEquals([parseQty("0,00012"), parseQty("1.234,5"), parseQty("0.5"), parseQty("abc")], [0.00012, 1234.5, 0.5, null]);
  assertEquals([qtyInput(0.1 + 0.2), qtyInput(1234.5), priceFmt(0.0000178), priceFmt(8474.14)], ["0,3", "1234,5", "R$ 0,0000178", "R$ 8.474,14"]);
  assertEquals(tradeGain(t("a", "compra", "2026-01-01", 2, 1500000, 1000), 10000), 499000);
});

Deno.test("o Pix para a corretora que o banco já avisou é o pagamento da compra", () => {
  const conta: Account = { ...eth, id: "c", type: "conta" };
  const pix: Tx = { id: "p", date: "2026-12-19", amount: -50000, accountId: "c", kind: "despesa", categoryId: null, description: "", name: "Pix", status: "ok", source: "notificacao", createdAt: 0 };
  assertEquals(paymentOf(50000, "2026-12-20", "compra", [pix], [conta])?.id, "p");
  assertEquals([paymentOf(50000, "2026-12-25", "compra", [pix], [conta]), paymentOf(50000, "2026-12-20", "compra", [{ ...pix, transferId: "x" }], [conta]), paymentOf(50000, "2026-12-20", "venda", [pix], [conta])], [null, null, null]);
});

Deno.test("quantidade: em cripto o ponto continua decimal; em ação, 1.500 são mil e quinhentas", () => {
  assertEquals([parseQty("0.125"), parseQty("1.500"), parseQty("2.345")], [0.125, 1.5, 2.345]);
  assertEquals([parseQty("1.500", true), parseQty("0.125", true), parseQty("10.5", true)], [1500, 0.125, 10.5]);
});
