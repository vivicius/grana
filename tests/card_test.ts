import { assertEquals } from "jsr:@std/assert@1";
import { buildInvoices, invoiceOf } from "../src/domain/card.ts";
import { brl, evalMoney, parseBRL, splitCents } from "../src/domain/money.ts";
import type { Account, Tx } from "../src/domain/types.ts";

const card: Account = {
  id: "card", name: "Nubank cartão", type: "cartao", icon: "card", color: "roxo",
  initial: 0, initialDate: "2026-11-08", order: 1, closingDay: 7, dueDay: 14, limit: 100000,
};

let seq = 0;
const tx = (date: string, amount: number, extra: Partial<Tx> = {}): Tx => ({
  id: `t${++seq}`, date, amount, accountId: "card", kind: "despesa", categoryId: "c", description: "x",
  name: "x", status: "ok", source: "manual", createdAt: 0, ...extra,
});

Deno.test("invoiceOf: antes do dia 7 fica na fatura do mês", () => {
  assertEquals(invoiceOf("2026-12-06", 7, 14), { month: "2026-12", closing: "2026-12-07", due: "2026-12-14" });
});

Deno.test("invoiceOf: compra NO dia 7 já cai na fatura seguinte", () => {
  assertEquals(invoiceOf("2026-12-07", 7, 14), { month: "2027-01", closing: "2027-01-07", due: "2027-01-14" });
});

Deno.test("invoiceOf: dia 31 de dezembro vira fatura de janeiro (troca de ano)", () => {
  assertEquals(invoiceOf("2026-12-31", 7, 14).month, "2027-01");
  assertEquals(invoiceOf("2026-01-07", 7, 14).month, "2026-02");
});

Deno.test("invoiceOf: vencimento antes do fechamento cai no mês seguinte ao fechamento", () => {
  assertEquals(invoiceOf("2026-03-10", 25, 5), { month: "2026-04", closing: "2026-03-25", due: "2026-04-05" });
});

Deno.test("buildInvoices: total, pagamento parcial e saldo levado para a próxima", () => {
  const txs: Tx[] = [
    tx("2026-11-20", -30000),
    tx("2026-12-01", -12000),
    // paga 300,00 da fatura de dezembro (vence 14/12)
    tx("2026-12-14", 30000, { kind: "transferencia", invoiceMonth: "2026-12", transferId: "p1" }),
    tx("2026-12-10", -5000),
  ];
  const inv = buildInvoices(card, txs, "2026-12-20");
  const dez = inv.find((i) => i.month === "2026-12")!;
  const jan = inv.find((i) => i.month === "2027-01")!;
  assertEquals(dez.purchases, 42000);
  assertEquals(dez.payments, 30000);
  assertEquals(dez.remaining, 12000);
  assertEquals(dez.state, "fechada");
  assertEquals(jan.carried, 12000);
  assertEquals(jan.purchases, 5000);
  assertEquals(jan.total, 17000);
  assertEquals(jan.state, "aberta");
});

Deno.test("buildInvoices: estorno reduz a fatura e previsto entra em fatura futura", () => {
  const txs: Tx[] = [
    tx("2026-12-10", -10000),
    tx("2026-12-11", 2500), // estorno
    tx("2027-01-10", -3000, { status: "previsto" }),
  ];
  const inv = buildInvoices(card, txs, "2026-12-20");
  assertEquals(inv.find((i) => i.month === "2027-01")!.purchases, 7500);
  const fev = inv.find((i) => i.month === "2027-02")!;
  assertEquals(fev.purchases, 3000);
  assertEquals(fev.state, "futura");
});

Deno.test("buildInvoices: fatura totalmente paga fica 'paga'", () => {
  const txs: Tx[] = [
    tx("2026-11-20", -10000),
    tx("2026-12-14", 10000, { kind: "transferencia", invoiceMonth: "2026-12" }),
  ];
  const dez = buildInvoices(card, txs, "2026-12-20").find((i) => i.month === "2026-12")!;
  assertEquals(dez.state, "paga");
  assertEquals(dez.remaining, 0);
});

Deno.test("dinheiro: formato, leitura e divisão em parcelas", () => {
  assertEquals(brl(123456), "R$ 1.234,56");
  assertEquals(brl(-625), "-R$ 6,25");
  assertEquals(parseBRL("6,25"), 625);
  assertEquals(parseBRL("1.234,5"), 123450);
  assertEquals(parseBRL("R$ 70.21"), 7021);
  assertEquals(parseBRL("abc"), null);
  assertEquals(splitCents(1000, 3), [334, 333, 333]);
});

Deno.test("pagamento de fatura anterior ao app não vira crédito nem mexe no saldo do cartão", async () => {
  const { balanceOf } = await import("../src/domain/balances.ts");
  const c: Account = { ...card, initialDate: "2026-12-08" };
  const txs: Tx[] = [
    tx("2026-12-14", -42000),
    tx("2026-12-10", 20000, { kind: "transferencia", transferId: "old" }), // pagou a fatura que vence 14/12
  ];
  const inv = buildInvoices(c, txs, "2026-12-14");
  assertEquals(inv.map((i) => i.month), ["2027-01"]);
  assertEquals(inv[0].total, 42000);
  assertEquals(balanceOf(c, txs), -42000);
});

Deno.test("pagou a mais: a diferença vira crédito na fatura seguinte", () => {
  const txs: Tx[] = [
    tx("2026-11-20", -10000),
    tx("2026-12-14", 15000, { kind: "transferencia", invoiceMonth: "2026-12" }),
    tx("2026-12-20", -8000),
  ];
  const inv = buildInvoices(card, txs, "2026-12-20");
  const jan = inv.find((i) => i.month === "2027-01")!;
  assertEquals(jan.carried, -5000);
  assertEquals(jan.total, 3000);
});

Deno.test("ponto seguido de três números é milhar; o resto continua como era", () => {
  const casos: [string, number][] = [["1.500", 150000], ["R$ 1.500", 150000], ["-1.500", -150000], ["12.345.678", 1234567800], ["150.000", 15000000],
    ["1.5", 150], ["1.50", 150], ["70.21", 7021], ["0.125", 13], ["1.500,50", 150050], ["1500", 150000], ["1500.50", 150050], ["1,500", 150]];
  for (const [t, c] of casos) assertEquals(parseBRL(t), c, t);
  assertEquals([evalMoney("1.500+2"), evalMoney("3x1.500")], [150200, 450000]);
});
