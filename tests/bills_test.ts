import { assertEquals } from "jsr:@std/assert@1";
import { billStatus, instanceId, instancesFor, payBillTx, shouldAutoDebit } from "../src/domain/bills.ts";
import type { Account, Bill, BillInstance, Tx } from "../src/domain/types.ts";

const claude: Bill = { id: "claude", name: "Claude", amount: 11000, dueDay: 18, accountId: "conta", categoryId: "ass", autoDebit: true, active: true, icon: "x" };
const luz: Bill = { id: "luz", name: "Luz", amount: null, dueDay: 28, accountId: "conta", categoryId: "luz", autoDebit: false, active: true, icon: "x" };
const velha: Bill = { ...luz, id: "velha", active: false };

Deno.test("instâncias do mês: uma por conta fixa ativa, juntando com o que já existe", () => {
  const existing: BillInstance[] = [{ id: "claude_2026-12", billId: "claude", month: "2026-12", paid: true, txId: "bill_claude_2026-12" }];
  const list = instancesFor("2026-12", [claude, luz, velha], existing);
  assertEquals(list.map((i) => i.id), ["claude_2026-12", "luz_2026-12"]);
  assertEquals(list[0].paid, true);
  assertEquals(list[1].dueDate, "2026-12-28");
  assertEquals(instanceId("luz", "2026-12"), "luz_2026-12");
});

Deno.test("avulsas (achadas no Gmail) aparecem no mês delas", () => {
  const avulsa: BillInstance = { id: "avulsa_1", billId: null, month: "2026-12", name: "IPVA", amount: 5000, dueDate: "2026-12-30" };
  assertEquals(instancesFor("2026-12", [], [avulsa]).length, 1);
  assertEquals(instancesFor("2027-01", [], [avulsa]).length, 0);
});

Deno.test("status: a definir, aberta, hoje, atrasada, paga", () => {
  const [c, p] = instancesFor("2026-12", [claude, luz], []);
  assertEquals(billStatus(p, luz, "2026-12-10"), "a-definir");
  assertEquals(billStatus(c, claude, "2026-12-10"), "aberta");
  assertEquals(billStatus(c, claude, "2026-12-18"), "hoje");
  assertEquals(billStatus(c, claude, "2026-12-19"), "atrasada");
  assertEquals(billStatus({ ...c, paid: true }, claude, "2026-12-19"), "paga");
});

Deno.test("pagar a mesma conta duas vezes gera o MESMO lançamento (não duplica entre aparelhos)", () => {
  const [c] = instancesFor("2026-12", [claude], []);
  const a = payBillTx(c, claude, "2026-12-18", 1);
  const b = payBillTx(c, claude, "2026-12-18", 2);
  assertEquals(a.id, "bill_claude_2026-12");
  assertEquals(a.id, b.id);
  assertEquals(a.amount, -11000);
  assertEquals(a.billInstanceId, "claude_2026-12");
});

Deno.test("débito automático só com saldo e só no dia (ou depois)", () => {
  const [c] = instancesFor("2026-12", [claude], []);
  assertEquals(shouldAutoDebit(c, claude, 5000, "2026-12-18"), false); // R$ 50,00 não cobre R$ 110
  assertEquals(shouldAutoDebit(c, claude, 11000, "2026-12-18"), true);
  assertEquals(shouldAutoDebit(c, claude, 50000, "2026-12-17"), false);
  assertEquals(shouldAutoDebit({ ...c, paid: true }, claude, 50000, "2026-12-18"), false);
  assertEquals(shouldAutoDebit(instancesFor("2026-12", [luz], [])[0], { ...luz, autoDebit: true }, 50000, "2026-12-28"), false); // sem valor
});

Deno.test("marcar como paga uma conta que já foi cobrada (veio pela notificação) usa esse lançamento em vez de lançar outro", async () => {
  const { chargeForBill } = await import("../src/domain/bills.ts");
  const accounts = [{ id: "conta", type: "conta" }, { id: "cartao", type: "cartao" }] as Account[];
  const [c] = instancesFor("2026-12", [claude], []); // vence dia 18, sai da conta
  const ntf: Tx = {
    id: "ntf_1", date: "2026-12-18", amount: -11000, accountId: "cartao", kind: "despesa", categoryId: null, name: "Claude.ai Subscription",
    description: "Compra aprovada · Compra de R$ 110,00 APROVADA em CLAUDE.AI SUBSCRIPTION", status: "ok", source: "notificacao", createdAt: 1,
  };
  assertEquals(chargeForBill(c, claude, [ntf], accounts)?.id, "ntf_1");
  assertEquals(chargeForBill(c, claude, [{ ...ntf, amount: -10990 }], accounts), null); // outro valor
  assertEquals(chargeForBill(c, claude, [{ ...ntf, billInstanceId: "outra_2026-12" }], accounts), null); // já é de outra conta
  assertEquals(chargeForBill(c, claude, [{ ...ntf, date: "2026-12-29" }], accounts), null); // longe do vencimento
  assertEquals(chargeForBill(c, claude, [{ ...ntf, date: "2026-12-21", name: "Loja", description: "Loja" }], accounts), null); // 3 dias, cartão, sem o nome
  assertEquals(chargeForBill(c, claude, [{ ...ntf, date: "2026-12-21" }], accounts)?.id, "ntf_1"); // 3 dias, com o nome
});

Deno.test("o que ainda sai da conta: só não pagas, só da conta pedida, sem valor conta à parte", async () => {
  const { pendingFrom } = await import("../src/domain/bills.ts");
  const card: Bill = { ...claude, id: "streaming", amount: 1990, accountId: "cartao" };
  const insts = instancesFor("2026-12", [claude, luz, card], [{ id: "claude_2026-12", billId: "claude", month: "2026-12", paid: false }]);
  assertEquals(pendingFrom(insts, [claude, luz, card], new Set(["conta"])), { total: 11000, unknown: 1, count: 2 });
  const paid = insts.map((i) => (i.billId === "claude" ? { ...i, paid: true } : i));
  assertEquals(pendingFrom(paid, [claude, luz, card], new Set(["conta"])), { total: 0, unknown: 1, count: 1 });
});
