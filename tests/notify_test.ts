import { assertEquals } from "jsr:@std/assert@1";
import { instancesFor, payBillTx } from "../src/domain/bills.ts";
import { learnFromNotification, notificationParty, notificationTx, parseNubank, partyPattern } from "../src/domain/notify.ts";
import type { Account, Bill, BillInstance, Category, InboxItem, Rule, Tx } from "../src/domain/types.ts";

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
  assertEquals(p.txs.map((t) => t.id), ["ntf_10", "ntf_11", "ntf_11_e"]); // a fatura paga vira conta → cartão
  assertEquals(p.removes, ["ntf_10", "ntf_11", "ntf_12"]);
  assertEquals(p.notes.map((n) => [n.key, n.title, n.silent, n.tag]), [
    ["ok_ntf_10", "Lançado: Uber R$ 17,93", true, "ntf_ntf_10"],
    ["ok_ntf_11", "Lançado: Pagamento da fatura R$ 300,00", true, "ntf_ntf_11"],
    ["limite_ntf_10", "Limite de hoje", true, "limite-dia"],
  ]);
  assertEquals(p.notes.find((n) => n.tag === "limite-dia")!.body, "▰▰▱▱▱▱▱▱▱▱ 18%\nR$ 17,93 de R$ 100,00 · sobra R$ 82,07");
  assertEquals(p.notes.find((n) => n.key === "ok_ntf_10")!.body, "cartao · Uber");
  // limite ligado depois da compra: a barra não conta ela e nem manda aviso
  const later = planPhone({ accounts, txs: [], rules, categories: cats, inbox, settings: { theme: "auto", dayLimits: { [today]: { cents: 10000, from: 9e15 } } } }, today);
  assertEquals(later.notes.some((n) => n.tag === "limite-dia"), false);
  // o amigo devolveu a parte dele: a barra desce
  const volta = planPhone({ accounts, txs: p.txs, rules, categories: cats, inbox: [item("ntf_13", "Transferência recebida", "Você recebeu uma transferência de R$ 10,00 de FULANO DE TAL.")], settings: { theme: "auto", dayLimits: { [today]: 10000 } } }, today);
  assertEquals(volta.notes.find((n) => n.tag === "limite-dia")?.body, "▰▱▱▱▱▱▱▱▱▱ 8%\nR$ 7,93 de R$ 100,00 · sobra R$ 92,07");
});

// conta fixa de R$ 110 que vence dia 15 e sai da conta corrente (a cobrança de verdade pode vir no cartão)
const assin: Bill = { id: "assin", name: "Claude", amount: 11000, dueDay: 15, accountId: "conta", categoryId: "ali", autoDebit: true, active: true, icon: "x" };
const dia = 86400_000;

Deno.test("conta fixa: a notificação com o mesmo valor no dia do vencimento é o pagamento dela (não vira outro gasto)", () => {
  const ctx = { accounts, rules, categories: cats, txs: [], bills: [assin], billInstances: [] };
  const n = item("ntf_30", "Compra aprovada", "Compra de R$ 110,00 APROVADA em CLAUDE.AI SUBSCRIPTION para o cartão com final 1234.");
  const r = notificationTx(n, ctx);
  assertEquals(r.status, "lancar");
  assertEquals([r.tx!.name, r.tx!.categoryId, r.tx!.accountId, r.tx!.billInstanceId], ["Claude", "ali", "cartao", "assin_2026-12"]);
  assertEquals([r.billPaid?.id, r.billPaid?.paid, r.billPaid?.txId], ["assin_2026-12", true, "ntf_30"]);
  // já marcada como paga na lista: a notificação é a mesma cobrança, não lança de novo
  const pay = payBillTx(instancesFor("2026-12", [assin], [])[0], assin, "2026-12-15", 1);
  const paid: BillInstance = { id: "assin_2026-12", billId: "assin", month: "2026-12", paid: true, txId: pay.id };
  assertEquals(notificationTx(n, { ...ctx, txs: [pay], billInstances: [paid] }).status, "repetida");
  // no dia do vencimento vale mesmo sem o nome (R$ 110 no dia = a conta)
  const sameDay = notificationTx(item("ntf_35", "Compra aprovada", "Compra de R$ 110,00 APROVADA em LOJA EXEMPLO para o cartão."), ctx);
  assertEquals(sameDay.tx?.billInstanceId, "assin_2026-12");
});

Deno.test("conta fixa: outro valor, longe do vencimento ou de outro jeito e sem o nome não é a conta", () => {
  const ctx = { accounts, rules, categories: cats, txs: [], bills: [assin], billInstances: [] };
  const other = notificationTx(item("ntf_31", "Compra aprovada", "Compra de R$ 109,90 APROVADA em LOJA EXEMPLO para o cartão."), ctx);
  assertEquals([other.status, other.tx?.billInstanceId, other.billPaid], ["lancar", undefined, undefined]);
  const far = notificationTx(item("ntf_32", "Compra aprovada", "Compra de R$ 110,00 APROVADA em CLAUDE.AI SUBSCRIPTION para o cartão.", at + 10 * dia), ctx);
  assertEquals(far.tx?.billInstanceId, undefined);
  // 2 dias depois, no cartão (a conta sai da conta corrente) e sem o nome: pode ser qualquer compra de R$ 110
  const twoDays = notificationTx(item("ntf_33", "Compra aprovada", "Compra de R$ 110,00 APROVADA em LOJA EXEMPLO para o cartão.", at + 2 * dia), ctx);
  assertEquals(twoDays.tx?.billInstanceId, undefined);
  // com o nome da conta no texto, até uma semana depois vale
  const named = notificationTx(item("ntf_34", "Compra aprovada", "Compra de R$ 110,00 APROVADA em CLAUDE.AI SUBSCRIPTION para o cartão.", at + 5 * dia), ctx);
  assertEquals(named.tx?.billInstanceId, "assin_2026-12");
  // sem as contas no contexto, tudo como antes
  assertEquals(notificationTx(item("ntf_36", "Compra aprovada", "Compra de R$ 110,00 APROVADA em LOJA EXEMPLO para o cartão."), { accounts, rules, categories: cats, txs: [] }).tx?.billInstanceId, undefined);
});

Deno.test("robô: a notificação da conta fixa marca a conta como paga, avisa, e a cobrança repetida não lança de novo", async () => {
  const { planPhone } = await import("../robot/plan.ts");
  const text = "Compra de R$ 110,00 APROVADA em CLAUDE.AI SUBSCRIPTION para o cartão.";
  const inbox = [item("ntf_50", "Compra aprovada", text), item("ntf_51", "Compra aprovada", text, at + 3 * 3600_000)];
  const p = planPhone({ accounts, txs: [], rules, categories: cats, inbox, settings: null, bills: [assin], billInstances: [] }, "2026-12-15");
  assertEquals(p.txs.map((t) => [t.id, t.name, t.billInstanceId]), [["ntf_50", "Claude", "assin_2026-12"]]);
  assertEquals(p.bills.map((b) => [b.id, b.paid, b.txId]), [["assin_2026-12", true, "ntf_50"]]);
  assertEquals(p.removes, ["ntf_50", "ntf_51"]);
  assertEquals(p.notes.map((n) => n.body), ["cartao · Alimentação · conta do mês paga"]);
});

Deno.test("aprende com a sua correção: as próximas notificações da mesma loja vêm com o seu nome e categoria", () => {
  const ctx0 = { accounts, rules: [] as Rule[], categories: cats, txs: [] as Tx[] };
  const nupay = (id: string, v: string, loja: string) => item(id, "Pagamento com NuPay aprovado", `R$ ${v} em 1x no crédito sem juros com NuPay APROVADO em ${loja}.`);
  // lançamentos de antes do conserto do "1x"
  const old = (id: string, v: string, loja: string): Tx => ({ ...notificationTx(nupay(id, v, loja), ctx0).tx!, name: "1x", categoryId: null });
  const a = old("ntf_40", "15,94", "Uber"), b = old("ntf_41", "22,10", "Uber"), c = old("ntf_42", "50,00", "LOJA EXEMPLO");
  assertEquals(notificationParty(a.description), "UBER");
  assertEquals(partyPattern("PADARIA REAL 0123 *"), "PADARIA REAL");
  const l = learnFromNotification(a, { name: "Uber", categoryId: "uber" }, [], [a, b, c], () => "r9")!;
  assertEquals(l.rule, { id: "r9", pattern: "UBER", amount: null, name: "Uber", categoryId: "uber" });
  assertEquals(l.also.map((t) => [t.id, t.name, t.categoryId]), [["ntf_41", "Uber", "uber"]]); // a outra do Uber; a da loja fica como está

  // loja com número que muda (filial, pedido): a regra reconhece igual
  const pad = notificationTx(item("ntf_44", "Compra aprovada", "Compra de R$ 8,00 APROVADA em PADARIA DO ZE 0042 para o cartão."), ctx0).tx!;
  const lp = learnFromNotification(pad, { name: "Padaria", categoryId: "ali" }, [], [pad], () => "r10")!;
  assertEquals(lp.rule.pattern, "PADARIA DO ZE");
  const next = notificationTx(item("ntf_45", "Compra aprovada", "Compra de R$ 9,50 APROVADA em PADARIA DO ZE 0107 para o cartão."), { ...ctx0, rules: [lp.rule] }).tx!;
  assertEquals([next.name, next.categoryId], ["Padaria", "ali"]);

  // corrigir de novo atualiza a mesma regra; sem mudança, ou lançamento que não veio de notificação, não aprende nada
  assertEquals(learnFromNotification(next, { name: "Padaria do Zé", categoryId: "ali" }, [lp.rule], [next], () => "r11")!.rule.id, "r10");
  assertEquals(learnFromNotification(next, { name: next.name, categoryId: next.categoryId }, [lp.rule], [next], () => "r12"), null);
  assertEquals(learnFromNotification({ ...next, source: "manual" }, { name: "X", categoryId: null }, [], [], () => "r13"), null);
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

Deno.test("pagamento da fatura: sai da conta e entra no cartão (uma vez só)", () => {
  const ctx = { accounts, rules, categories: cats, txs: [] as Tx[] };
  const r = notificationTx(item("ntf_f1", "Nubank", "Recebemos seu pagamento no valor de R$ 450,00. Obrigado!"), ctx);
  assertEquals(r.status, "lancar");
  const [a, b] = [r.tx!, r.peer!];
  assertEquals([a.kind, a.accountId, a.peerAccountId, a.amount, a.name, a.transferId], ["transferencia", "conta", "cartao", -45000, "Pagamento da fatura", "ntf_f1"]);
  assertEquals([b.id, b.accountId, b.peerAccountId, b.amount, b.transferId], ["ntf_f1_e", "cartao", "conta", 45000, "ntf_f1"]);
  // já lançado (à mão ou pelo extrato) dois dias depois: não repete
  const byHand: Tx = { ...a, id: "m9_s", source: "manual", date: "2026-12-17", transferId: "m9" };
  assertEquals(notificationTx(item("ntf_f2", "Nubank", "Recebemos seu pagamento no valor de R$ 450,00. Obrigado!"), { ...ctx, txs: [byHand] }).status, "repetida");
  // outro pagamento qualquer (sem "fatura") não é a fatura
  assertEquals(notificationTx(item("ntf_f3", "Pix", "Pagamento de R$ 30,00 realizado via Pix para FULANO."), ctx).tx?.kind, "despesa");
});

Deno.test("mesmo valor em 10 minutos: outra pessoa ou outra loja é outro lançamento; na dúvida fica para revisar", async () => {
  const { planPhone } = await import("../robot/plan.ts");
  const run = (inbox: InboxItem[], txs: Tx[] = [], r: Rule[] = []) => {
    const p = planPhone({ accounts, txs, rules: r, categories: cats, inbox, settings: null }, "2026-12-15");
    return [p.txs.map((t) => t.id), inbox.filter((i) => !p.removes.includes(i.id)).map((i) => i.id)]; // lançados, para revisar
  };
  const min = 60_000;
  const pix = (id: string, de: string, m: number) => item(id, "Transferência recebida", `Você recebeu uma transferência de R$ 40,00 de ${de}.`, at + m * min);
  assertEquals(run([pix("ntf_a", "FULANA DE TAL", 0), pix("ntf_b", "CICLANO DA SILVA", 3), pix("ntf_c", "BELTRANA SOUZA", 6)]), [["ntf_a", "ntf_b", "ntf_c"], []]);
  assertEquals(run([pix("ntf_a", "FULANA DE TAL", 0), pix("ntf_b", "Fulana de Tal", 3)]), [["ntf_a"], []]); // avisou de novo
  assertEquals(run([pix("ntf_a", "FULANA DE TAL", 0), pix("ntf_b", "FULANA DE TAL SOUZA", 3)]), [["ntf_a"], ["ntf_b"]]); // nome cortado?

  const compra = (id: string, loja: string, m: number) => item(id, "Compra aprovada", `Compra de R$ 10,00 APROVADA em ${loja} para o cartão.`, at + m * min);
  assertEquals(run([compra("ntf_a", "BAR EXEMPLO", 0), compra("ntf_b", "UBER *TRIP", 5)]), [["ntf_a", "ntf_b"], []]);
  assertEquals(run([compra("ntf_a", "UBER *EATS", 0), compra("ntf_b", "UBER *TRIP", 5)]), [["ntf_a", "ntf_b"], []]);
  assertEquals(run([compra("ntf_a", "LOJA 0042", 0), compra("ntf_b", "LOJA 0107", 5)]), [["ntf_a"], ["ntf_b"]]);

  // lançado à mão na hora: mesmo nome (ou o nome da regra) some; outro nome fica para revisar
  const mao = (name: string): Tx => ({ id: "m1", date: "2026-12-15", amount: -1000, accountId: "cartao", kind: "despesa", categoryId: null, description: name, name, status: "ok", source: "atalho", createdAt: at });
  assertEquals(run([compra("ntf_a", "BAR EXEMPLO", 1)], [mao("Bar Exemplo")]), [[], []]);
  assertEquals(run([compra("ntf_a", "TRANSPORTES*BUS", 1)], [mao("Busão")], [{ id: "r", pattern: "TRANSPORTES", amount: null, name: "Busão", categoryId: null }]), [[], []]);
  assertEquals(run([compra("ntf_a", "BAR EXEMPLO", 1)], [mao("Cerveja")]), [[], ["ntf_a"]]);
});

Deno.test("compra em 3x avisada pelo celular: entra a 1ª parcela e as outras ficam previstas", async () => {
  const { planPhone } = await import("../robot/plan.ts");
  const ctx = { accounts, rules, categories: cats, txs: [] as Tx[] };
  const n = item("ntf_p", "Pagamento com NuPay aprovado", "R$ 100,00 em 3x no crédito sem juros com NuPay APROVADO em LOJA EXEMPLO.");
  const p = planPhone({ ...ctx, inbox: [n, { ...n, id: "ntf_q", createdAt: at + 60_000 }], settings: null }, "2026-12-15");
  assertEquals(p.txs.map((t) => [t.id, t.date, t.amount, t.status, t.installment?.n, t.name]), [
    ["ntf_p", "2026-12-15", -3334, "ok", 1, "Loja Exemplo"], ["ntf_p_p2", "2027-01-15", -3333, "previsto", 2, "Loja Exemplo"], ["ntf_p_p3", "2027-02-15", -3333, "previsto", 3, "Loja Exemplo"]]);
  assertEquals(p.removes, ["ntf_p", "ntf_q"]); // o aviso repetido não entra de novo
  assertEquals(p.notes[0].title, "Lançado: Loja Exemplo 3× de R$ 33,34");
  // outros jeitos de dizer
  const read = (text: string) => { const r = parseNubank("Compra aprovada", text); return r && r !== "ignorar" ? r.installments ?? 1 : r; };
  assertEquals(read("Compra de R$ 300,00 em 3x APROVADA em LOJA X para o cartão."), 3);
  assertEquals(read("Compra de R$ 300,00 APROVADA em LOJA X para o cartão. Parcele em até 12x."), 1);
  assertEquals(read("Compra de R$ 300,00 em 1x APROVADA em LOJA X."), 1);
  // não dá para saber o valor de cada parcela: fica para revisar
  for (const t of ["Compra em 3x de R$ 100,00 APROVADA em LOJA X.", "Compra de R$ 300,00 em 3x com juros APROVADA em LOJA X.", "Compra parcelada de R$ 300,00 APROVADA em LOJA X."]) assertEquals(read(t), null, t);
  // já lançada à mão à vista na mesma hora: pergunta
  const mao: Tx = { id: "m1", date: "2026-12-15", amount: -10000, accountId: "cartao", kind: "despesa", categoryId: null, description: "Loja Exemplo", name: "Loja Exemplo", status: "ok", source: "manual", createdAt: at };
  assertEquals(notificationTx(n, { ...ctx, txs: [mao] }).status, "revisar");
});
