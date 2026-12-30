import { assertEquals } from "jsr:@std/assert@1";
import { boletoNotice, boletoPaid, placeBoleto, senderOf } from "../src/domain/boletos.ts";
import { notificationTx } from "../src/domain/notify.ts";
import { aliasOf, guessBill } from "../src/domain/payees.ts";
import type { Account, Bill, BillInstance, Category, InboxItem } from "../src/domain/types.ts";

const bill = (id: string, name: string, dueDay: number, categoryId: string | null = null, amount: number | null = null): Bill =>
  ({ id, name, amount, dueDay, accountId: "conta", categoryId, autoDebit: false, active: true, icon: "x" });
const cats: Category[] = [{ id: "en", name: "Energia", kind: "despesa", icon: "x", color: "azul", order: 0, limit: null }];
const accounts: Account[] = [{ id: "conta", name: "Conta", type: "conta", icon: "x", color: "azul", initial: 0, initialDate: "2026-12-14", order: 0 }];
const at = Date.UTC(2026, 11, 22, 11, 55);
const item = (id: string, title: string, text: string, createdAt = at): InboxItem => ({ id, type: "notificacao", createdAt, title, text });
const aviso = item("ntf_1", "Você tem um novo boleto", "COPEL-DIS - R$ 123,45");

Deno.test("aviso de boleto novo: quem cobra e quanto; agendado, pago ou compra não são", () => {
  assertEquals(boletoNotice("Você tem um novo boleto", "COPEL-DIS - R$ 123,45"), { payee: "COPEL-DIS", amount: 12345 });
  assertEquals(boletoNotice("Novo boleto", "Emitido por EMPRESA X no valor de R$ 1.050,00."), { payee: "EMPRESA X", amount: 105000 });
  assertEquals(boletoNotice("Boleto pago", "Pagamento de R$ 10,00"), null);
  assertEquals(boletoNotice("Compra aprovada", "Compra de R$ 10,00 em LOJA"), null);
});

Deno.test("adivinha a conta: nome, tipo (Copel = luz), categoria, o que aprendeu; na dúvida não chuta", () => {
  const spot = bill("s", "Spotify", 15);
  assertEquals(guessBill("COPEL-DIS", [spot, bill("a", "Copel", 28)], cats)?.id, "a");
  assertEquals(guessBill("COPEL-DIS", [spot, bill("b", "Conta de luz", 10)], cats)?.id, "b");
  assertEquals(guessBill("COPEL-DIS", [spot, bill("c", "Apartamento", 10, "en")], cats)?.id, "c");
  assertEquals(guessBill("COPEL-DIS", [bill("b", "Luz casa", 10), bill("d", "Luz praia", 10)], cats), null);
  assertEquals(guessBill("ADM EXEMPLO 0319", [spot, bill("e", "Condomínio", 5)], cats), null);
  assertEquals(guessBill("ADM EXEMPLO 0412", [spot, { ...bill("e", "Condomínio", 5), aliases: [aliasOf("ADM EXEMPLO 0319")] }], cats)?.id, "e");
});

Deno.test("aviso + e-mail do mesmo boleto = uma conta só, no mês do vencimento de verdade", () => {
  const luz = bill("luz", "Copel", 28, "en");
  const r = notificationTx(aviso, { accounts, rules: [], categories: cats, txs: [], bills: [luz], billInstances: [] });
  if (r.status !== "boleto") throw new Error(r.status);
  assertEquals([r.inst.id, r.inst.amount, r.inst.paid, r.repeated], ["luz_2026-12", 12345, undefined, false]);
  // aviso repetido
  const again = notificationTx({ ...aviso, id: "ntf_2" }, { accounts, rules: [], categories: cats, txs: [], bills: [luz], billInstances: [r.inst] });
  assertEquals(again.status === "boleto" && again.repeated && again.inst.id, "luz_2026-12");
  // e-mail dias depois, vencendo em janeiro: muda de mês, não duplica
  const mail = placeBoleto({ amount: 12345, date: "2026-12-27", dueDate: "2027-01-10", pix: "PIX", source: "claude" }, luz, [r.inst])!;
  assertEquals([mail.repeated, mail.remove, mail.inst.id, mail.inst.dueDate, mail.inst.amount, mail.inst.pix], [true, "luz_2026-12", "luz_2027-01", "2027-01-10", 12345, "PIX"]);
  // e-mail primeiro, aviso depois: também é um só
  const first = placeBoleto({ amount: 12345, date: "2026-12-21", dueDate: "2027-01-10", source: "claude" }, luz, [])!;
  assertEquals(placeBoleto({ amount: 12345, date: "2026-12-22", source: "celular" }, luz, [first.inst])!.repeated, true);
});

Deno.test("dezembro já pago ou já com valor: o boleto novo é o de janeiro; valor fixo igual todo mês não é repetido", () => {
  const luz = bill("luz", "Copel", 28);
  const dez: BillInstance = { id: "luz_2026-12", billId: "luz", month: "2026-12", amount: 9000, paid: true, dueDate: "2026-12-10" };
  assertEquals(placeBoleto({ amount: 12345, date: "2026-12-22", source: "celular" }, luz, [dez])!.inst.id, "luz_2027-01");
  const cond = bill("c", "Condomínio", 5);
  const nov = placeBoleto({ amount: 50000, date: "2026-11-24", dueDate: "2026-12-07", source: "claude" }, cond, [])!.inst;
  const novo = placeBoleto({ amount: 50000, date: "2026-12-22", dueDate: "2027-01-07", source: "claude" }, cond, [nov])!;
  assertEquals([novo.repeated, novo.inst.id], [false, "c_2027-01"]);
});

Deno.test("pagou o boleto antes do vencimento: vira um gasto só e a conta fica paga", () => {
  const luz = bill("luz", "Copel", 28, "en");
  const inst = placeBoleto({ amount: 12345, date: "2026-12-22", dueDate: "2027-01-10", source: "claude" }, luz, [])!.inst;
  const ctx = { accounts, rules: [], categories: cats, txs: [], bills: [luz], billInstances: [inst] };
  assertEquals(boletoPaid("Pagamento agendado", "Boleto de R$ 123,45 agendado"), null);
  for (const n of [item("ntf_7", "Pagamento realizado", "O boleto de R$ 123,45 para COPEL-DIS foi pago."), item("ntf_8", "Pix enviado", "Você enviou um Pix de R$ 123,45 para COPEL DISTRIBUICAO S A.")]) {
    const r = notificationTx(n, ctx);
    assertEquals([r.status, r.tx?.amount, r.tx?.categoryId, r.billPaid?.id, r.billPaid?.paid], ["lancar", -12345, "en", "luz_2027-01", true]);
    assertEquals(notificationTx({ ...n, id: "ntf_9" }, { ...ctx, billInstances: [r.billPaid!] }).status, "repetida");
  }
});

Deno.test("robô: boleto conhecido entra nas contas sem gasto; desconhecido fica para você escolher", async () => {
  const { planPhone } = await import("../robot/plan.ts");
  const p = planPhone({ accounts, txs: [], rules: [], categories: cats, inbox: [aviso, item("ntf_5", "Você tem um novo boleto", "EMPRESA QUALQUER - R$ 50,00")], settings: null, bills: [bill("luz", "Copel", 28)], billInstances: [] }, "2026-12-22");
  assertEquals([p.txs.length, p.bills.map((b) => b.id), p.removes], [0, ["luz_2026-12"], ["ntf_1"]]);
  assertEquals(p.notes.map((n) => n.url), ["./#/contas", "./#/contas"]);
});

// Um boleto falso por e-mail, com o nome da mesma conta, não pode trocar o código do verdadeiro.
const certo = { amount: 12345, date: "2026-12-22", dueDate: "2027-01-10", barcode: "1".repeat(47), pix: "PIX-CERTO", from: "contas@luz.example", source: "claude" as const };
const falso = { ...certo, date: "2026-12-26", barcode: undefined, pix: "PIX-FALSO", from: "golpe@outro.example" };

Deno.test("boleto com outro código nunca troca o que já está: mostra os dois e espera a escolha", () => {
  const luz = bill("luz", "Copel", 28, "en");
  const inst = placeBoleto(certo, luz, [])!.inst;
  assertEquals([inst.pix, inst.codeFrom], ["PIX-CERTO", "contas@luz.example"]);
  const casos = {
    "mesmo valor": falso,
    "sem valor": { ...falso, amount: null },
    "sem valor nem vencimento": { ...falso, amount: null, dueDate: null },
    "outro valor": { ...falso, amount: 99900 },
    "outro código de barras": { ...falso, pix: undefined, barcode: "2".repeat(47) },
    "um dos dois diferente": { ...falso, barcode: "1".repeat(47) },
  };
  for (const [caso, b] of Object.entries(casos)) {
    const p = placeBoleto(b, luz, [inst])!;
    assertEquals([p.clash?.pix, p.clash?.barcode, p.clash?.codeFrom], ["PIX-CERTO", "1".repeat(47), "contas@luz.example"], caso);
  }
  // conta que só tinha código de barras: um Pix sozinho também é outro código
  assertEquals(!!placeBoleto(falso, luz, [{ ...inst, pix: undefined }])!.clash, true);
  // escolheu o novo: não sobra código do antigo misturado
  const novo = placeBoleto(falso, luz, [inst])!.inst;
  assertEquals([novo.pix, novo.barcode, novo.codeFrom], ["PIX-FALSO", undefined, "golpe@outro.example"]);
});

Deno.test("o mesmo boleto de novo, ou o código que faltava, continua entrando sozinho", () => {
  const luz = bill("luz", "Copel", 28, "en");
  const inst = placeBoleto(certo, luz, [])!.inst;
  const pontos = "1".repeat(5) + "." + "1".repeat(42); // mesma linha digitável, com pontuação
  assertEquals(placeBoleto({ ...certo, barcode: pontos }, luz, [inst])!.clash, undefined);
  const aviso1 = placeBoleto({ amount: 12345, date: "2026-12-22", source: "celular" }, luz, [])!.inst;
  const junto = placeBoleto(certo, luz, [aviso1])!;
  assertEquals([junto.repeated, junto.clash, junto.inst.pix, junto.inst.codeFrom], [true, undefined, "PIX-CERTO", "contas@luz.example"]);
});

Deno.test("quem mandou: vem na frente do assunto e o assunto não consegue fingir outro remetente", () => {
  assertEquals(senderOf("contas@luz.example · Sua conta chegou"), { from: "contas@luz.example", subject: "Sua conta chegou" });
  assertEquals(senderOf("golpe@outro.example · contas@luz.example · Sua conta"), { from: "golpe@outro.example", subject: "contas@luz.example · Sua conta" });
  assertEquals(senderOf("Sua conta chegou"), { from: null, subject: "Sua conta chegou" });
  assertEquals(senderOf(undefined), { from: null, subject: "" });
});
