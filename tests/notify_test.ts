import { assertEquals } from "jsr:@std/assert@1";
import { notificationTx, parseNubank } from "../src/domain/notify.ts";
import type { Account, Category, InboxItem, Rule, Tx } from "../src/domain/types.ts";

// Formatos aproximados das notificações do Nubank (a ajustar com prints reais).
Deno.test("compra no crédito vai para o cartão", () => {
  assertEquals(parseNubank("Compra aprovada", "Compra de R$ 17,93 APROVADA em UBER *TRIP para o cartão com final 1234."),
    { kind: "despesa", on: "cartao", amount: 1793, party: "UBER *TRIP" });
  assertEquals(parseNubank("Nubank", "Você fez uma compra de R$ 1.250,00 em MAGAZINE LUIZA no crédito."),
    { kind: "despesa", on: "cartao", amount: 125000, party: "MAGAZINE LUIZA" });
});

Deno.test("compra no débito sai da conta", () => {
  // NuPay: "em 1x" é a parcela, a loja vem depois de "APROVADO em"
  assertEquals(parseNubank("Pagamento com NuPay aprovado", "R$ 15,94 em 1x no crédito sem juros com NuPay APROVADO em Uber."),
    { kind: "despesa", on: "cartao", amount: 1594, party: "UBER" });
  assertEquals((parseNubank("Pagamento com NuPay aprovado", "R$ 120,00 em 3x no crédito sem juros com NuPay APROVADO em LOJA EXEMPLO.") as { party: string }).party, "LOJA EXEMPLO");
  assertEquals(parseNubank("Compra no débito aprovada", "Compra de R$ 3,50 APROVADA em LANCHONETE EXEMPLO no débito."),
    { kind: "despesa", on: "conta", amount: 350, party: "LANCHONETE EXEMPLO" });
});

Deno.test("Pix enviado e recebido", () => {
  assertEquals(parseNubank("Transferência enviada", "Você enviou uma transferência de R$ 4,50 para Fulana de Tal."),
    { kind: "despesa", on: "conta", amount: 450, party: "FULANA DE TAL" });
  assertEquals(parseNubank("Transferência recebida", "Você recebeu uma transferência de R$ 12,50 de CICLANO DA SILVA."),
    { kind: "receita", on: "conta", amount: 1250, party: "CICLANO DA SILVA" });
  assertEquals(parseNubank("Pix no crédito", "Seu Pix no crédito de R$ 116,38 para GOOGLE BRASIL foi realizado."),
    { kind: "despesa", on: "cartao", amount: 11638, party: "GOOGLE BRASIL" });
});

Deno.test("o que não é gasto é ignorado; o que mexe em dinheiro mas não sei ler fica para revisar", () => {
  assertEquals(parseNubank("Seu dinheiro rendeu", "Seu dinheiro rendeu R$ 0,93 hoje."), "ignorar");
  assertEquals(parseNubank("Compra recusada", "Compra de R$ 50,00 em LOJA X não foi aprovada."), "ignorar");
  assertEquals(parseNubank("Oi", "Confira as novidades do app"), "ignorar");
  assertEquals(parseNubank("Fatura paga", "Recebemos o pagamento de R$ 300,00 da sua fatura."), null);
  assertEquals(parseNubank("Dinheiro guardado", "Você guardou R$ 100,00 na caixinha Turbo."), null);
  assertEquals(parseNubank("?", "Algo de R$ 9,99 aconteceu"), null);
});

Deno.test("alerta de preço (Bitcoin subiu/caiu) é só informação: ignora; compra de cripto de verdade fica para revisar", () => {
  const ign = [
    ["Bitcoin subiu 3%", "O Bitcoin subiu 3,21% nas últimas 24 horas e está cotado a R$ 560.312,45."],
    ["Alerta de preço", "O preço do Bitcoin atingiu R$ 600.000,00."],
    ["BTC caiu 6%", "Bitcoin caiu 6% hoje: R$ 498.120,00. Bom momento para comprar?"],
    ["Nubank Cripto", "Ethereum está em queda de 9% em 24h, valendo R$ 18.204,77."],
    ["Seu investimento em cripto", "Seu Bitcoin valorizou 3% e agora vale R$ 1.240,10."],
  ];
  for (const [t, b] of ign) assertEquals(parseNubank(t, b), "ignorar", b);
  assertEquals(parseNubank("Compra de cripto", "Sua compra de R$ 50,00 em Bitcoin foi concluída."), null);
  assertEquals(parseNubank("Compra programada", "Compra programada de Bitcoin no valor de R$ 25,00 realizada."), null);
  assertEquals(parseNubank("Venda concluída", "Você vendeu R$ 100,00 de Bitcoin."), null);
  // "caiu" sem falar de cotação continua sendo lido normalmente
  assertEquals(parseNubank("Transferência recebida", "Caiu na conta! Você recebeu uma transferência de R$ 80,00 de CICLANO DA SILVA."),
    { kind: "receita", on: "conta", amount: 8000, party: "CICLANO DA SILVA" });
});

const acc = (id: string, type: Account["type"]): Account => ({ id, name: id, type, icon: "Bank", color: "azul", initial: 0, initialDate: "2026-12-14", order: 0 });
const accounts = [acc("conta", "conta"), acc("cartao", "cartao"), acc("velho", "cartao")];
accounts[2].archived = true;
const cats: Category[] = [{ id: "uber", name: "Uber", kind: "despesa", icon: "Car", color: "azul", order: 0, limit: null }, { id: "ali", name: "Alimentação", kind: "despesa", icon: "Fork", color: "areia", order: 1, limit: null }];
const rules: Rule[] = [{ id: "r1", pattern: "LANCHONETE EXEMPLO", amount: null, name: "RU", categoryId: "ali" }];
const at = Date.UTC(2026, 11, 16, 2, 30); // 15/12 23:30 em Brasília
const item = (id: string, title: string, text: string, createdAt = at): InboxItem => ({ id, type: "notificacao", createdAt, title, text });

Deno.test("vira lançamento com nome, categoria, conta certa e data de Brasília", () => {
  const r = notificationTx(item("ntf_1", "Compra aprovada", "Compra de R$ 17,93 APROVADA em UBER *TRIP para o cartão com final 1234."), { accounts, rules, categories: cats, txs: [] });
  assertEquals(r.status, "lancar");
  const t = r.tx!;
  assertEquals([t.id, t.accountId, t.amount, t.kind, t.name, t.categoryId, t.date, t.source, t.status], ["ntf_1", "cartao", -1793, "despesa", "Uber", "uber", "2026-12-15", "notificacao", "ok"]);
  const ru = notificationTx(item("ntf_2", "x", "Compra de R$ 3,50 APROVADA em LANCHONETE EXEMPLO no débito."), { accounts, rules, categories: cats, txs: [] }).tx!;
  assertEquals([ru.accountId, ru.name, ru.categoryId], ["conta", "RU", "ali"]);
});

Deno.test("não lança duas vezes: mesma notificação repetida ou já lançado à mão na hora", () => {
  const n = item("ntf_3", "Compra aprovada", "Compra de R$ 6,25 APROVADA em TRANSPORTES*BUS para o cartão.");
  const first = notificationTx(n, { accounts, rules, categories: cats, txs: [] }).tx!;
  const again = notificationTx({ ...n, id: "ntf_4", createdAt: at + 60_000 }, { accounts, rules, categories: cats, txs: [first] });
  assertEquals(again.status, "repetida");
  const later = notificationTx({ ...n, id: "ntf_5", createdAt: at + 3 * 3600_000 }, { accounts, rules, categories: cats, txs: [first] });
  assertEquals(later.status, "lancar"); // outro busão, horas depois
  const byHand: Tx = { ...first, id: "m1", source: "manual", createdAt: at - 5 * 60_000 };
  assertEquals(notificationTx({ ...n, id: "ntf_6" }, { accounts, rules, categories: cats, txs: [byHand] }).status, "repetida");
});

Deno.test("robô: lança, tira da caixa, avisa sem som e manda a barra do limite do dia", async () => {
  const { planPhone } = await import("../robot/plan.ts");
  const today = "2026-12-15";
  const inbox = [
    item("ntf_10", "Compra aprovada", "Compra de R$ 17,93 APROVADA em UBER *TRIP para o cartão com final 1234."),
    item("ntf_11", "Fatura paga", "Recebemos o pagamento de R$ 300,00 da sua fatura."),
    item("ntf_12", "Seu dinheiro rendeu", "Seu dinheiro rendeu R$ 0,93 hoje."),
  ];
  const p = planPhone({ accounts, txs: [], rules, categories: cats, inbox, settings: { theme: "auto", dayLimits: { [today]: 10000 } } }, today);
  assertEquals(p.txs.map((t) => t.id), ["ntf_10"]);
  assertEquals(p.removes, ["ntf_10", "ntf_12"]); // a fatura fica para revisar
  assertEquals(p.notes.map((n) => [n.key, n.title, n.silent, n.tag]), [
    ["ok_ntf_10", "Lançado: Uber R$ 17,93", true, "ntf_ntf_10"],
    ["rev_ntf_11", "Para revisar no Grana", true, "ntf_ntf_11"],
    ["limite_ntf_10", "Limite de hoje", true, "limite-dia"],
  ]);
  assertEquals(p.notes.find((n) => n.tag === "limite-dia")!.body, "▰▰▱▱▱▱▱▱▱▱ 18%\nR$ 17,93 de R$ 100,00 · sobra R$ 82,07");
  assertEquals(p.notes.find((n) => n.key === "ok_ntf_10")!.body, "cartao · Uber");
  // limite ligado depois da compra: a barra não conta ela e nem manda aviso
  const later = planPhone({ accounts, txs: [], rules, categories: cats, inbox, settings: { theme: "auto", dayLimits: { [today]: { cents: 10000, from: 9e15 } } } }, today);
  assertEquals(later.notes.some((n) => n.tag === "limite-dia"), false);
});

Deno.test("notificação para revisar vira rascunho de lançamento, com Alimentação de padrão", async () => {
  const { notificationPreset } = await import("../src/domain/notify.ts");
  const ctx = { accounts, rules, categories: cats, txs: [] };
  const fatura = notificationPreset(item("ntf_20", "Fatura", "Pagamento de R$ 45,90 na fatura do cartão."), ctx);
  assertEquals([fatura.kind, fatura.amount, fatura.accountId, fatura.categoryId], ["despesa", 4590, "cartao", "ali"]);
  const estorno = notificationPreset(item("ntf_21", "Estorno", "Estorno de R$ 12,00 recebido."), ctx);
  assertEquals([estorno.kind, estorno.amount, estorno.accountId, estorno.categoryId], ["receita", 1200, "conta", null]);
  // compra que o leitor entende: a regra manda na categoria
  const regra = notificationPreset(item("ntf_22", "Compra aprovada", "Compra de R$ 9,50 APROVADA em LANCHONETE EXEMPLO para o cartão."), ctx);
  assertEquals([regra.name, regra.categoryId, regra.amount], ["RU", "ali", 950]);
  const uber = notificationPreset(item("ntf_23", "Compra aprovada", "Compra de R$ 20,00 APROVADA em UBER *TRIP para o cartão."), ctx);
  assertEquals(uber.categoryId, "uber"); // categoria de mesmo nome ganha da Alimentação
});
