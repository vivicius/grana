import assert from "node:assert/strict";
import { fit, latin, spendPdf, textWidth } from "../src/domain/pdf.ts";
import { periodLabel, reportFile, spendAccounts, spendMonths, spendReport, spendText } from "../src/domain/spendreport.ts";
import type { Tx } from "../src/domain/types.ts";
import { crc32, spendXlsx } from "../src/domain/xlsx.ts";
import { ACCOUNTS, CARD_ITEMS, CATEGORIES } from "./fixtures.ts";

const tx = (id: string, o: Partial<Tx>): Tx => ({
  id, date: "2026-12-20", amount: -1000, accountId: "conta", kind: "despesa", categoryId: "seed_cat_mercado", description: id, name: id, status: "ok", source: "manual", createdAt: 0, ...o,
});
const TXS: Tx[] = [
  ...CARD_ITEMS, // 14/12 no cartão: fatura de janeiro
  tx("Feira", { amount: -15050 }),
  tx("Devolução", { amount: 2050, date: "2026-12-21" }),
  tx("Lanche", { amount: -1200, categoryId: null }),
  tx("Salário", { kind: "receita", amount: 300000, categoryId: "seed_cat_salario" }),
  tx("Guardei", { kind: "transferencia", amount: -5000 }),
  tx("Fone", { accountId: "cartao", amount: -10000, date: "2027-01-20", status: "previsto", categoryId: "seed_cat_lazer", installment: { group: "g", n: 2, total: 3 } }),
];
const base = { txs: TXS, accounts: ACCOUNTS, categories: CATEGORIES };
const dez = spendReport({ ...base, accountIds: ["conta"], from: "2026-12", to: "2026-12" });
const card = spendReport({ ...base, accountIds: ["cartao"], from: "2026-12", to: "2026-12" });

Deno.test("exportar: soma o mês, estorno desconta, transferência e entrada ficam fora", () => {
  assert.equal(dez.total, 14200);
  assert.deepEqual(dez.groups.map((g) => [g.name, g.amount, g.items.length]), [["Mercado", 13000, 2], ["Sem categoria", 1200, 1]]);
});

Deno.test("exportar: cartão conta no mês da compra (não no da fatura), e só entra a conta escolhida", () => {
  assert.equal(card.total, 11800); // comprado em 14/12, fatura de janeiro
  assert.equal(spendReport({ ...base, accountIds: ["cartao"], from: "2027-01", to: "2027-01" }).total, 10000); // só a parcela de janeiro
  assert.equal(spendReport({ ...base, accountIds: [], from: "2026-12", to: "2026-12" }).total, 14200 + 11800);
  assert.ok(card.hasCard);
  assert.deepEqual(card.accounts, ["Cartão"]);
  assert.equal(spendReport({ ...base, accountIds: ["conta"], from: "2027-01", to: "2027-01" }).count, 0);
  const all = spendReport({ ...base, accountIds: [], from: "2026-12", to: "2027-01" });
  assert.equal(all.total, 14200 + 11800 + 10000);
  assert.ok(spendText(all, true).startsWith("De dezembro de 2026 a janeiro de 2027, as despesas somaram"));
  assert.ok(spendText(all, true).includes("Fone (parcela 2/3, prevista), R$ 100,00 em 20/01/2027"));
});

Deno.test("exportar: meses disponíveis não vão até a última parcela; investimento sem gasto não aparece", () => {
  assert.deepEqual(spendMonths([...TXS, tx("Antigo", { date: "2026-10-03" })], "2026-12"), { first: "2026-10", last: "2026-12" });
  assert.deepEqual(spendAccounts(ACCOUNTS, TXS).map((a) => a.id), ["conta", "cartao"]);
});

Deno.test("exportar: texto corrido, com e sem os detalhes, e vazio", () => {
  assert.equal(spendText(dez, true), [
    "Em dezembro de 2026, as despesas somaram R$ 142,00 em 3 gastos (Conta).",
    "Mercado somou R$ 130,00 (92%) em 2 gastos: Feira, R$ 150,50 em 20/12; e estorno de Devolução, R$ 20,50 em 21/12.",
    "Sem categoria somou R$ 12,00 (8%) em 1 gasto: Lanche, R$ 12,00 em 20/12.",
  ].join("\n\n"));
  assert.equal(spendText(dez, false), ["Despesas de dezembro de 2026", "Conta", "", "• Mercado: R$ 130,00 (92%)", "• Sem categoria: R$ 12,00 (8%)", "", "Total: R$ 142,00 em 3 gastos"].join("\n"));
  assert.equal(spendText(spendReport({ ...base, accountIds: ["conta"], from: "2027-03", to: "2027-03" }), true), "Nenhuma despesa em março de 2027 (Conta).");
  assert.equal(periodLabel("2026-10", "2026-12"), "outubro a dezembro de 2026");
  assert.equal(periodLabel("2026-12", "2027-01"), "dezembro de 2026 a janeiro de 2027");
  assert.equal(reportFile(dez, "pdf"), "despesas-2026-12.pdf");
});

Deno.test("exportar: em Moradia, condomínio e luz saem separados e não contam em dobro", () => {
  const home = (id: string, amount: number, o: Partial<Tx> = {}) => tx(id, { amount, categoryId: "seed_cat_moradia", ...o });
  const run = (txs: Tx[]) => spendReport({ ...base, txs, accountIds: [], from: "2026-12", to: "2026-12" });
  const r = run([home("Condomínio", -50000), home("Boleto", -12000, { description: "Pagamento - COPEL-DIS" }), home("Conta de luz", -8000), home("Aluguel", -90000, { description: "Residencial Exemplo" }), tx("Luzia", {})]);
  assert.deepEqual(r.groups[0].parts, [{ name: "Condomínio", amount: 50000, count: 1 }, { name: "Luz", amount: 20000, count: 2 }, { name: "Outros", amount: 90000, count: 1 }]);
  assert.equal(r.total, 161000);
  assert.ok(spendText(r, false).includes("• Moradia: R$ 1.600,00 (99%)\n   - Condomínio: R$ 500,00\n   - Luz: R$ 200,00\n   - Outros: R$ 900,00\n• Mercado"));
  assert.ok(new TextDecoder().decode(spendXlsx(r, false)).includes("<f>D5+D9</f><v>1610</v>"));
  assert.deepEqual(run([home("Sofá", -1000)]).groups[0].parts, []); // nada para separar
});

Deno.test("exportar: planilha é um zip válido, com texto escapado e nunca fórmula", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const r = spendReport({ ...base, txs: [tx("x", { name: '=1+1 <"Zé" & cia>\u0001' })], accountIds: [], from: "2026-12", to: "2026-12" });
  const b = spendXlsx(r, true);
  assert.deepEqual([...b.slice(0, 4)], [0x50, 0x4b, 3, 4]);
  const s = new TextDecoder().decode(b);
  assert.ok(s.includes('t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;&quot;Zé&quot; &amp; cia&gt;</t>'));
  assert.ok(s.includes("sheet2.xml") && !new TextDecoder().decode(spendXlsx(r, false)).includes("sheet2.xml"));
});

Deno.test("exportar: PDF só com letras que ele sabe escrever, índice certo e várias páginas", () => {
  assert.equal(latin("Pão de açúcar 🍞 – ‘ok’ 日"), "Pão de açúcar - 'ok'");
  assert.equal(textWidth("ação", 10), textWidth("acao", 10));
  assert.ok(textWidth(fit("nome muito comprido mesmo", 10, 60), 10) <= 60);
  const many = Array.from({ length: 120 }, (_, i) => tx(`Gasto ${i}`, {}));
  const pdf = spendPdf(spendReport({ ...base, txs: many, accountIds: [], from: "2026-12", to: "2026-12" }), true, "2026-12-31");
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /\/Count [3-9] /);
  const at = pdf.slice(pdf.lastIndexOf("xref\n0")).split("\n").slice(3).filter((l) => l.endsWith(" n ")).map((l) => Number(l.slice(0, 10)));
  at.forEach((p, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, p)));
  // deno-lint-ignore no-control-regex
  assert.ok(/^[\x00-\x7f]*$/.test(pdf));
});
