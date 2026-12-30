import { assert, assertEquals } from "jsr:@std/assert@1";
import { cleanName, finalizeImport, parseStatement, suggestPattern, toDrafts } from "../src/domain/importer.ts";
import { matchRule } from "../src/domain/rules.ts";
import { balanceOf } from "../src/domain/balances.ts";
import { buildInvoices } from "../src/domain/card.ts";
import { addMonths } from "../src/domain/dates.ts";
import type { Account, Rule, Tx } from "../src/domain/types.ts";

const conta: Account = { id: "conta", name: "Nubank", type: "conta", icon: "bank", color: "roxo", initial: 0, initialDate: "2026-01-01", order: 0 };
const card: Account = { id: "card", name: "Cartão", type: "cartao", icon: "card", color: "roxo", initial: 0, initialDate: "2026-01-01", order: 1, closingDay: 7, dueDay: 14 };
const ctx = { accounts: [conta, card], rules: [] as Rule[], now: 1 };

Deno.test("extrato da conta Nubank (CSV) em centavos", () => {
  const csv = `Data,Valor,Identificador,Descrição
01/11/2026,-6.25,aaa-1,Compra no débito - VIACAO CENTRAL
03/11/2026,-189.40,aaa-2,"Pagamento de boleto efetuado - LUZ DISTRIBUIDORA S.A."
05/11/2026,2500.00,aaa-3,Transferência recebida pelo Pix - EMPRESA X LTDA
`;
  const r = parseStatement("NU_2026_11.csv", csv);
  assertEquals(r.kind, "conta");
  assertEquals(r.rows.map((x) => x.amount), [-625, -18940, 250000]);
  assertEquals(r.rows[0], { date: "2026-11-01", amount: -625, description: "Compra no débito - VIACAO CENTRAL", externalId: "aaa-1" });
});

Deno.test("fatura do cartão (date,title,amount): compra vira negativa, ônibus repetido não some", () => {
  const csv = `date,title,amount
2026-11-02,Ifood *Ifood,35.90
2026-11-02,Viacao,6.25
2026-11-02,Viacao,6.25
2026-11-10,Pagamento recebido,-500.00
`;
  const r = parseStatement("Nubank_2026-11.csv", csv);
  assertEquals(r.kind, "cartao");
  assertEquals(r.rows.map((t) => t.amount), [-3590, -625, -625, 50000]);
  assertEquals(new Set(r.rows.map((t) => t.externalId)).size, 4);
});

Deno.test("OFX", () => {
  const ofx = `<OFX><BANKMSGSRSV1><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261101000000[-3:BRT]<TRNAMT>-6.25<FITID>x1<MEMO>Compra no débito - VIACAO</STMTTRN></BANKMSGSRSV1></OFX>`;
  const r = parseStatement("a.ofx", ofx);
  assertEquals(r.kind, "conta");
  assertEquals(r.rows[0], { date: "2026-11-01", amount: -625, description: "Compra no débito - VIACAO", externalId: "x1" });
});

Deno.test("regras: trecho+valor ganha de só trecho, que ganha de só valor", () => {
  const rules: Rule[] = [
    { id: "1", pattern: "", amount: 625, name: "Busão", categoryId: "bus" },
    { id: "2", pattern: "ifood", amount: null, name: "iFood", categoryId: "food" },
    { id: "3", pattern: "LUZ", amount: null, name: "Luz", categoryId: "luz" },
  ];
  assertEquals(matchRule(rules, "Ifood *Ifood", -625)?.id, "2");
  assertEquals(matchRule(rules, "Viacao", -625)?.id, "1");
  assertEquals(matchRule(rules, "Pagamento de boleto - Luz Distribuidora", -18940)?.id, "3");
  assertEquals(matchRule(rules, "Padaria", -1200), null);
});

Deno.test("nome limpo e trecho sugerido para 'lembrar'", () => {
  assertEquals(cleanName("Compra no débito - VIACAO CENTRAL"), "Viacao Central");
  assertEquals(cleanName("Transferência enviada pelo Pix - FULANO DE TAL - •••.123.456-•• - NU PAGAMENTOS"), "Fulano De Tal");
  assertEquals(suggestPattern("Pagamento de boleto efetuado - LUZ DISTRIBUIDORA S.A."), "LUZ DISTRIBUIDORA S A");
});

const cardFile = (rows: string) => parseStatement("fatura.csv", `date,title,amount\n${rows}`).rows;

Deno.test("importar o mesmo arquivo duas vezes: tudo marcado como repetido", () => {
  const rows = cardFile("2026-11-02,Ifood *Ifood,35.90\n2026-11-02,Viacao,6.25\n");
  const first = toDrafts(rows, card, [], ctx);
  const saved: Tx[] = first.drafts.map((d) => d.tx);
  const again = toDrafts(rows, card, saved, ctx);
  assert(again.drafts.every((d) => d.duplicate));
  assertEquals(again.drafts.map((d) => d.tx.id), first.drafts.map((d) => d.tx.id));
});

Deno.test("parcela 1/3 lança as futuras como previsto; a 2/3 importada depois confirma a prevista", () => {
  const r1 = toDrafts(cardFile("2026-12-10,Loja - Parcela 1/3,50.00\n"), card, [], ctx);
  assertEquals(r1.drafts[0].tx.installment?.n, 1);
  assertEquals(r1.projections.map((t) => t.installment!.n), [2, 3]);
  assertEquals(r1.projections.map((t) => t.status), ["previsto", "previsto"]);
  const saved = [r1.drafts[0].tx, ...r1.projections];
  const r2 = toDrafts(cardFile("2027-01-10,Loja - Parcela 2/3,50.00\n2027-01-12,Viacao,6.25\n"), card, saved, ctx);
  const p2 = r2.drafts.find((d) => d.tx.installment?.n === 2)!;
  assertEquals(p2.tx.id, r1.projections[0].id);
  assertEquals(p2.duplicate, false);
  assertEquals(p2.confirmsForecast, true);
  assertEquals(p2.tx.status, "ok");
  assertEquals(r2.projections.length, 0); // a 3/3 já existe
});

Deno.test("parcela com a data da compra original fica presa na fatura do arquivo", () => {
  const rows = cardFile("2026-12-20,Ifood,30.00\n2026-12-22,Viacao,6.25\n2026-10-10,Loja - Parcela 3/5,50.00\n");
  const r = toDrafts(rows, card, [], ctx);
  const p = r.drafts.find((d) => d.tx.installment)!;
  assertEquals(p.tx.invoiceMonth, "2027-01");
  assertEquals(r.projections.map((t) => t.invoiceMonth), ["2027-02", "2027-03"]);
});

Deno.test("busão lançado à mão não duplica quando a fatura chega", () => {
  const manual: Tx = {
    id: "m1", date: "2026-11-02", amount: -625, accountId: "card", kind: "despesa", categoryId: "bus", description: "Busão",
    name: "Busão", status: "ok", source: "atalho", createdAt: 0,
  };
  const r = toDrafts(cardFile("2026-11-03,Viacao,6.25\n2026-11-03,Viacao,6.25\n"), card, [manual], ctx);
  assertEquals(r.drafts.map((d) => d.duplicate), [true, false]);
  assertEquals(r.drafts[0].matchId, "m1");
});

Deno.test("pagamento da fatura vira transferência entre a conta e o cartão", () => {
  const r = toDrafts(cardFile("2026-11-10,Pagamento recebido,-500.00\n"), card, [], ctx);
  assertEquals(r.drafts[0].tx.kind, "transferencia");
  assertEquals(r.drafts[0].tx.peerAccountId, "conta");
  const c = toDrafts(parseStatement("x.csv", "Data,Valor,Identificador,Descrição\n14/11/2026,-500.00,z1,Pagamento de fatura\n").rows, conta, [], ctx);
  assertEquals(c.drafts[0].tx.kind, "transferencia");
  assertEquals(c.drafts[0].tx.peerAccountId, "card");
});

Deno.test("regra sugere nome e categoria", () => {
  const rules: Rule[] = [{ id: "r", pattern: "IFOOD", amount: null, name: "iFood", categoryId: "food" }];
  const r = toDrafts(cardFile("2026-11-02,Ifood *Ifood,35.90\n"), card, [], { ...ctx, rules });
  assertEquals(r.drafts[0].tx.name, "iFood");
  assertEquals(r.drafts[0].tx.categoryId, "food");
  assertEquals(r.drafts[0].suggested, true);
});

Deno.test("fatura em aberto lançada no começo não duplica quando o arquivo do cartão chega", () => {
  const seed = (id: string, amount: number): Tx => ({
    id, date: "2026-12-14", amount, accountId: "card", kind: "despesa", categoryId: "x", description: "Busão",
    name: "Busão", status: "ok", source: "inicial", createdAt: 0,
  });
  const existing = [seed("s1", -625), seed("s2", -625), seed("s3", -7021)];
  const r = toDrafts(cardFile("2026-12-08,Viacao,6.25\n2026-12-09,Viacao,6.25\n2026-12-10,Viacao,6.25\n2026-12-10,Ifood,70.21\n"), card, existing, ctx);
  assertEquals(r.drafts.map((d) => d.duplicate), [true, true, false, true]);
  assertEquals(r.drafts[3].matchId, "s3");
});

Deno.test("extrato até o dia do saldo inicial é só histórico (o saldo do fim do dia já inclui), lançamento à mão no dia conta", () => {
  const late = { ...conta, initialDate: "2026-12-14", initial: 3503 };
  const c = toDrafts(parseStatement("x.csv", "Data,Valor,Identificador,Descrição\n13/12/2026,-10.00,a1,Padaria\n14/12/2026,-5.00,a2,Padaria\n15/12/2026,-2.00,a3,Padaria\n").rows, late, [], { ...ctx, accounts: [late, card] });
  assertEquals(c.drafts.map((d) => !!d.beforeStart), [true, true, false]);
  const manual: Tx = { id: "m", date: "2026-12-14", amount: -100, accountId: "conta", kind: "despesa", categoryId: null, description: "x", name: "x", status: "ok", source: "manual", createdAt: 0 };
  assertEquals(balanceOf(late, [...c.drafts.map((d) => d.tx), manual]), 3503 - 200 - 100);
});

Deno.test("fatura real chega: anotados no começo que ela não confirmou saem, e o total vira o da fatura", () => {
  const start = { ...card, initialDate: "2026-12-08" };
  const seed = (id: string, amount: number, name: string): Tx => ({
    id, date: "2026-12-14", amount, accountId: "card", kind: "despesa", categoryId: "x", description: name, name, status: "ok", source: "inicial", createdAt: 0,
  });
  const existing = [seed("s1", -625, "Busão"), seed("s2", -1350, "Lasanha")]; // lasanha foi anotada com valor errado
  const r = toDrafts(cardFile("2026-12-09,Viacao,6.25\n2026-12-10,Pontinho do Beco,13.70\n2026-12-05,Compra antiga,9.00\n"), start, existing, { ...ctx, accounts: [conta, start] });
  assertEquals(r.staleSeeds.map((t) => t.id), ["s2"]);
  assertEquals(r.drafts.map((d) => [d.duplicate, !!d.beforeStart]), [[true, false], [false, false], [false, true]]);
  const after = [...existing.filter((t) => t.id !== "s2"), ...r.drafts.filter((d) => !d.duplicate).map((d) => d.tx)];
  assertEquals(balanceOf(start, after), -625 - 1370); // a compra de 05/12 era da fatura anterior
});

Deno.test("fatura antiga não rouba os anotados da fatura em aberto", () => {
  const start = { ...card, initialDate: "2026-12-08" };
  const seed: Tx = { id: "s1", date: "2026-12-14", amount: -625, accountId: "card", kind: "despesa", categoryId: "bus", description: "Busão", name: "Busão", status: "ok", source: "inicial", createdAt: 0 };
  const old = toDrafts(cardFile("2026-12-05,Viacao,6.25\n"), start, [seed], { ...ctx, accounts: [conta, start] });
  assertEquals([old.drafts[0].duplicate, !!old.drafts[0].beforeStart, old.staleSeeds.length], [false, true, 0]);
  const cur = toDrafts(cardFile("2026-12-09,Viacao,6.25\n"), start, [seed], { ...ctx, accounts: [conta, start] });
  assertEquals(cur.drafts[0].matchId, "s1");
});

// A fatura parcial (baixada no meio do mês) às vezes tem a data da compra e a final, a do lançamento (um dia depois).
const keep = (r: { drafts: { tx: Tx; duplicate: boolean }[] }) => r.drafts.filter((d) => !d.duplicate).map((d) => d.tx);
const partial = "2026-11-27,Transportes*Bus,6.25\n2026-11-27,Transportes*Bus,6.25\n2026-11-27,Transportes*Bus,6.25\n2026-11-27,Acquaville,18.36\n";
const final = "2026-11-28,Transportes*Bus,6.25\n2026-11-28,Transportes*Bus,6.25\n2026-11-28,Acquaville,18.36\n2026-11-27,Transportes*Bus,6.25\n2026-12-01,Transportes*Bus,6.25\n";

Deno.test("fatura parcial e depois a final: compra que mudou de dia não entra de novo", () => {
  const first = keep(toDrafts(cardFile(partial), card, [], ctx));
  const r = toDrafts(cardFile(final), card, first, ctx);
  assertEquals(keep(r).map((t) => t.date), ["2026-12-01"]); // só o busão novo
  assertEquals(balanceOf(card, [...first, ...keep(r)]), -(625 * 4 + 1836));
});

Deno.test("fatura final e depois a parcial: também não duplica", () => {
  const first = keep(toDrafts(cardFile(final), card, [], ctx));
  const r = toDrafts(cardFile(partial), card, first, ctx);
  assertEquals(keep(r).length, 0);
});

Deno.test("compra igual em outra fatura, a 3 dias, é outra compra", () => {
  const dec = keep(toDrafts(cardFile("2026-12-05,Transportes*Bus,6.25\n"), card, [], ctx)); // fatura de dezembro
  const r = toDrafts(cardFile("2026-12-08,Transportes*Bus,6.25\n"), card, dec, ctx); // fecha dia 7: já é janeiro
  assertEquals(keep(r).length, 1);
});

Deno.test("conta (cada linha tem identificador do banco): Pix igual em dias vizinhos são dois Pix", () => {
  const head = "Data,Valor,Identificador,Descrição\n";
  const nov = keep(toDrafts(parseStatement("x.csv", head + "30/11/2026,-4.50,p1,Pix Fulana\n").rows, conta, [], ctx));
  const r = toDrafts(parseStatement("x.csv", head + "01/12/2026,-4.50,p2,Pix Fulana\n").rows, conta, nov, ctx);
  assertEquals(keep(r).length, 1);
});

Deno.test("o que veio da notificação do celular não duplica quando a fatura chega", () => {
  const fromPhone: Tx = {
    id: "ntf_1765850000", date: "2026-12-15", amount: -1793, accountId: "card", kind: "despesa", categoryId: "uber",
    name: "Uber", description: "Compra aprovada · Compra de R$ 17,93 APROVADA em UBER *TRIP", status: "ok", source: "notificacao", createdAt: 1,
  };
  const { drafts } = toDrafts(cardFile("2026-12-15,Uber *Trip,17.93\n2026-12-15,Padaria,9.00\n"), card, [fromPhone], ctx);
  assertEquals(drafts.map((d) => [d.duplicate, d.matchId ?? null]), [[true, "ntf_1765850000"], [false, null]]);
});

Deno.test("OFX com três casas depois do ponto continua decimal", () => {
  const r = parseStatement("a.ofx", "<OFX><STMTTRN><DTPOSTED>20261101<TRNAMT>-1.500<FITID>x1<MEMO>Padaria</STMTTRN></OFX>");
  assertEquals(r.rows[0].amount, -150);
});

// ── Parcelas ──
const card3 = (file: string, saved: Tx[]) => { // importa e devolve tudo que fica gravado
  const r = toDrafts(cardFile(file), card, saved, ctx);
  const now = finalizeImport(r.drafts.filter((d) => !d.duplicate).map((d) => d.tx), r.projections);
  return [...saved.filter((t) => !now.some((x) => x.id === t.id)), ...now];
};
const byInvoice = (txs: Tx[]) => Object.fromEntries(buildInvoices(card, txs, "2026-03-20").filter((i) => i.items.length).map((i) => [i.month, i.purchases]));
const parcelada = (group: string, date: string, source: Tx["source"], id: (n: number) => string): Tx[] => [1, 2, 3].map((n) => ({
  id: id(n), date: addMonths(date, n - 1), amount: -10000, accountId: "card", kind: "despesa", categoryId: "roupa", name: "Tênis", description: `Tênis - Parcela ${n}/3`,
  status: n === 1 ? "ok" : "previsto", source, createdAt: 0, installment: { group, n, total: 3 },
}));

Deno.test("parcelada lançada à mão (ou avisada pelo celular): cada fatura confirma a parcela dela, sem dobrar", () => {
  const casos = [parcelada("g1", "2026-03-10", "manual", (n) => `man_g1_${n}`), parcelada("ntf_1", "2026-03-10", "notificacao", (n) => (n === 1 ? "ntf_1" : `ntf_1_p${n}`))];
  for (const mao of casos) {
    let txs = card3("2026-03-10,Loja - Parcela 1/3,100.00\n2026-03-11,Padaria,5.00\n", mao);
    assertEquals(byInvoice(txs), { "2026-04": 10500, "2026-05": 10000, "2026-06": 10000 });
    txs = card3("2026-04-10,Loja - Parcela 2/3,100.00\n2026-04-11,Padaria,5.00\n", txs);
    txs = card3("2026-04-10,Loja - Parcela 2/3,100.00\n2026-04-11,Padaria,5.00\n", txs); // o mesmo arquivo de novo
    assertEquals(byInvoice(txs), { "2026-04": 10500, "2026-05": 10500, "2026-06": 10000 });
    const p2 = txs.find((t) => t.id === mao[1].id)!;
    assertEquals([p2.status, p2.name, p2.categoryId], ["ok", "Tênis", "roupa"]);
    // arquivo que repete em toda parcela a data da compra
    txs = card3("2026-03-10,Loja - Parcela 3/3,100.00\n2026-05-11,Padaria,5.00\n", txs);
    assertEquals(byInvoice(txs), { "2026-04": 10500, "2026-05": 10500, "2026-06": 10500 });
  }
});

Deno.test("à mão com centavos divididos: 33,34 aqui e 33,33 no banco é a mesma parcela", () => {
  const mao = parcelada("g1", "2026-03-10", "manual", (n) => `man_g1_${n}`).map((t, i) => ({ ...t, amount: i ? -3333 : -3334 }));
  const r = toDrafts(cardFile("2026-03-10,Loja - Parcela 1/3,33.33\n"), card, mao, ctx);
  assertEquals([r.drafts[0].duplicate, r.drafts[0].matchId, r.projections.length], [true, "man_g1_1", 0]);
});

Deno.test("duas compras parceladas iguais são duas: no mesmo dia e com meses de diferença", () => {
  const dois = "2026-03-10,Ingresso - Parcela 1/3,50.00\n2026-03-10,Ingresso - Parcela 1/3,50.00\n";
  let txs = card3(dois, []);
  assertEquals(byInvoice(txs), { "2026-04": 10000, "2026-05": 10000, "2026-06": 10000 });
  assertEquals(card3(dois, txs).length, 6); // importar de novo não repete
  txs = card3("2026-04-10,Ingresso - Parcela 2/3,50.00\n2026-04-10,Ingresso - Parcela 2/3,50.00\n", txs);
  assertEquals([txs.length, txs.filter((t) => t.status === "ok").length], [6, 4]);

  // a 2ª compra começa quando a 1ª está na última parcela
  txs = card3("2026-03-10,Curso - Parcela 1/3,50.00\n", []);
  txs = card3("2026-04-10,Curso - Parcela 2/3,50.00\n", txs);
  txs = card3("2026-05-10,Curso - Parcela 1/3,50.00\n2026-05-10,Curso - Parcela 3/3,50.00\n", txs);
  assertEquals(byInvoice(txs), { "2026-04": 5000, "2026-05": 5000, "2026-06": 10000, "2026-07": 5000, "2026-08": 5000 });
  txs = card3("2026-06-10,Curso - Parcela 2/3,50.00\n", txs);
  assertEquals([txs.length, txs.filter((t) => t.status === "previsto").length], [6, 1]);

  // as duas novas no mesmo arquivo, em parcelas diferentes
  txs = card3("2026-03-10,Curso - Parcela 1/3,50.00\n2026-03-10,Curso - Parcela 2/3,50.00\n", []);
  assertEquals(byInvoice(txs), { "2026-04": 10000, "2026-05": 10000, "2026-06": 5000 });
});
