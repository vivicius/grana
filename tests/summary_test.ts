import { assertEquals } from "jsr:@std/assert@1";
import { balanceOf, monthSummary, spendingByCategory } from "../src/domain/balances.ts";
import { dailyYield } from "../src/domain/yields.ts";
import { limitStatus } from "../src/domain/limits.ts";
import type { Account, Category, Tx } from "../src/domain/types.ts";

const conta: Account = { id: "conta", name: "Nubank", type: "conta", icon: "bank", color: "roxo", initial: 5000, initialDate: "2026-12-14", order: 0 };
const card: Account = { id: "card", name: "Cartão", type: "cartao", icon: "card", color: "roxo", initial: 0, initialDate: "2026-12-08", order: 1, closingDay: 7, dueDay: 14 };
const cats: Category[] = [
  { id: "food", name: "Delivery", icon: "x", color: "x", kind: "despesa", limit: 30000, order: 0 },
  { id: "bus", name: "Transporte", icon: "x", color: "x", kind: "despesa", limit: null, order: 1 },
  { id: "sal", name: "Salário", icon: "x", color: "x", kind: "receita", limit: null, order: 2 },
];
let n = 0;
const t = (accountId: string, date: string, amount: number, kind: Tx["kind"], categoryId: string | null, extra: Partial<Tx> = {}): Tx => ({
  id: `t${++n}`, date, amount, accountId, kind, categoryId, description: "", name: "", status: "ok", source: "manual", createdAt: 0, ...extra,
});

const txs: Tx[] = [
  t("card", "2026-12-14", -7021, "despesa", "food"),
  t("card", "2026-12-14", -625, "despesa", "bus"),
  t("conta", "2026-12-20", 250000, "receita", "sal"),
  t("conta", "2026-12-21", -1500, "despesa", "food"),
  // pagamento da fatura de janeiro: não é gasto
  t("conta", "2027-01-14", -7646, "transferencia", null, { transferId: "p", peerAccountId: "card" }),
  t("card", "2027-01-14", 7646, "transferencia", null, { transferId: "p", peerAccountId: "conta", invoiceMonth: "2027-01" }),
  // lançamento anterior à data inicial da conta: histórico, não mexe no saldo
  t("conta", "2026-12-01", -99999, "despesa", "food"),
  t("conta", "2026-12-22", 1234, "rendimento", null),
];

Deno.test("gastos do cartão contam no mês da fatura, com a própria categoria", () => {
  const dez = monthSummary("2026-12", [conta, card], txs, cats);
  const jan = monthSummary("2027-01", [conta, card], txs, cats);
  assertEquals(jan.cardSpend, 7646);
  assertEquals(jan.byCategory.find((c) => c.categoryId === "food")?.amount, 7021);
  assertEquals(jan.byCategory.find((c) => c.categoryId === "bus")?.amount, 625);
  assertEquals(jan.expense, 7646); // o pagamento da fatura (transferência) não soma de novo
  assertEquals(dez.income, 250000);
  assertEquals(dez.expense, 1500 + 99999);
  assertEquals(dez.net, 250000 - 1500 - 99999);
});

Deno.test("rendimento não entra em receita", () => {
  assertEquals(monthSummary("2026-12", [conta, card], txs, cats).income, 250000);
});

Deno.test("saldo = inicial + lançamentos desde a data inicial", () => {
  assertEquals(balanceOf(conta, txs, "2026-12-31"), 5000 + 250000 - 1500 + 1234);
  assertEquals(balanceOf(conta, txs), 5000 + 250000 - 1500 + 1234 - 7646);
  assertEquals(balanceOf(card, txs), -7021 - 625 + 7646);
});

Deno.test("previsto não mexe no saldo", () => {
  const extra = [...txs, t("conta", "2026-12-23", -500, "despesa", "food", { status: "previsto" })];
  assertEquals(balanceOf(conta, extra, "2026-12-31"), 5000 + 250000 - 1500 + 1234);
});

Deno.test("rendimento diário da caixinha", () => {
  assertEquals(dailyYield(100000, 0.055, 110), Math.round(100000 * 0.00055 * 1.1));
  assertEquals(dailyYield(0, 0.055, 110), 0);
});

Deno.test("limites: alerta a partir de 80%, estourou acima de 100%", () => {
  assertEquals(limitStatus(7999, 10000), "ok");
  assertEquals(limitStatus(8000, 10000), "alerta");
  assertEquals(limitStatus(10000, 10000), "alerta");
  assertEquals(limitStatus(10001, 10000), "estourou");
  assertEquals(limitStatus(5000, null), "ok");
});

Deno.test("gastos por categoria pela data da compra: só despesas confirmadas, estorno desconta, maior primeiro", () => {
  const t = (id: string, date: string, amount: number, categoryId: string | null, kind: Tx["kind"] = "despesa", status: Tx["status"] = "ok"): Tx => ({
    id, date, amount, accountId: "a", kind, categoryId, description: id, name: id, status, source: "manual", createdAt: 0,
  });
  const txs = [
    t("a", "2026-12-01", -1000, "food"), t("b", "2026-12-20", -300, "bus"), t("c", "2026-12-21", 200, "food"),
    t("d", "2026-11-30", -999, "food"), t("e", "2026-12-02", -500, null), t("f", "2026-12-03", -50, null, "transferencia"),
    t("g", "2026-12-04", -70, "food", "despesa", "previsto"), t("h", "2026-12-05", 900, "sal", "receita"),
  ];
  const accs = new Map<string, Account>([["a", { id: "a", name: "Conta", type: "conta", icon: "Bank", color: "azul", initial: 0, initialDate: "2026-11-01", order: 0 }],
    ["k", { id: "k", name: "Cartão", type: "cartao", icon: "CreditCard", color: "lilas", initial: 0, initialDate: "2026-11-01", order: 1, closingDay: 7, dueDay: 14 }]]);
  const r = spendingByCategory(txs, accs, "2026-12");
  assertEquals(r.slices, [{ categoryId: "food", amount: 800 }, { categoryId: null, amount: 500 }, { categoryId: "bus", amount: 300 }]);
  assertEquals(r.total, 1600);
  assertEquals(spendingByCategory(txs, accs).total, 2599);
  // cartão: compra de 15/12 cai na fatura que vence em janeiro, não em dezembro
  const bus = { ...t("i", "2026-12-15", -625, "bus"), accountId: "k" };
  assertEquals(spendingByCategory([bus], accs, "2026-12").total, 0);
  assertEquals(spendingByCategory([bus], accs, "2027-01").total, 625);
});
