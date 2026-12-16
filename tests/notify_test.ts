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
  assertEquals(parseNubank("Compra no débito aprovada", "Compra de R$ 3,50 APROVADA em RAPIDO REFEICOES no débito."),
    { kind: "despesa", on: "conta", amount: 350, party: "RAPIDO REFEICOES" });
});

Deno.test("Pix enviado e recebido", () => {
  assertEquals(parseNubank("Transferência enviada", "Você enviou uma transferência de R$ 4,50 para Marcela Jamir Alves."),
    { kind: "despesa", on: "conta", amount: 450, party: "MARCELA JAMIR ALVES" });
  assertEquals(parseNubank("Transferência recebida", "Você recebeu uma transferência de R$ 12,50 de MURILO FERNANDES SILVA."),
    { kind: "receita", on: "conta", amount: 1250, party: "MURILO FERNANDES SILVA" });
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

const acc = (id: string, type: Account["type"]): Account => ({ id, name: id, type, icon: "Bank", color: "azul", initial: 0, initialDate: "2026-12-14", order: 0 });
const accounts = [acc("conta", "conta"), acc("cartao", "cartao"), acc("velho", "cartao")];
accounts[2].archived = true;
const cats: Category[] = [{ id: "uber", name: "Uber", kind: "despesa", icon: "Car", color: "azul", order: 0, limit: null }, { id: "ali", name: "Alimentação", kind: "despesa", icon: "Fork", color: "areia", order: 1, limit: null }];
const rules: Rule[] = [{ id: "r1", pattern: "RAPIDO REFEICOES", amount: null, name: "RU", categoryId: "ali" }];
const at = Date.UTC(2026, 11, 16, 2, 30); // 15/12 23:30 em Brasília
const item = (id: string, title: string, text: string, createdAt = at): InboxItem => ({ id, type: "notificacao", createdAt, title, text });

Deno.test("vira lançamento com nome, categoria, conta certa e data de Brasília", () => {
  const r = notificationTx(item("ntf_1", "Compra aprovada", "Compra de R$ 17,93 APROVADA em UBER *TRIP para o cartão com final 1234."), { accounts, rules, categories: cats, txs: [] });
  assertEquals(r.status, "lancar");
  const t = r.tx!;
  assertEquals([t.id, t.accountId, t.amount, t.kind, t.name, t.categoryId, t.date, t.source, t.status], ["ntf_1", "cartao", -1793, "despesa", "Uber", "uber", "2026-12-15", "notificacao", "ok"]);
  const ru = notificationTx(item("ntf_2", "x", "Compra de R$ 3,50 APROVADA em RAPIDO REFEICOES no débito."), { accounts, rules, categories: cats, txs: [] }).tx!;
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
