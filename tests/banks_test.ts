import { assertEquals } from "jsr:@std/assert@1";
import { accountForBank, accountLabel, bankKey, bankOf, byBank } from "../src/domain/banks.ts";
import { notificationTx, parseBank } from "../src/domain/notify.ts";
import type { Account, InboxItem, Tx } from "../src/domain/types.ts";
import { CATEGORIES } from "./fixtures.ts";

const acc = (id: string, type: Account["type"], bank?: string, name = id): Account =>
  ({ id, name, type, bank, icon: "Bank", color: "azul", initial: 100000, initialDate: "2026-12-01", order: 0 });
const DOIS = [acc("nu", "conta", "nubank"), acc("br", "conta", "bradesco"), acc("nucard", "cartao", "nubank"), acc("brcard", "cartao", "bradesco")];
const when = Date.parse("2026-12-20T15:00:00-03:00");
const item = (app: string | undefined, title: string, text: string, id = "ntf_1", at = when): InboxItem => ({ id, type: "notificacao", createdAt: at, app, title, text });
const run = (it: InboxItem, accounts = DOIS, txs: Tx[] = []) => notificationTx(it, { accounts, txs, rules: [], categories: CATEGORIES });

Deno.test("reconhece o banco pelo nome do aplicativo, pelo pacote ou pelo que foi digitado", () => {
  for (const [t, id] of [["Bradesco", "bradesco"], ["Bradesco Cartões", "bradesco"], ["com.nu.production", "nubank"], ["Banco Itaú", "itau"], ["BB", "bb"], ["CAIXA", "caixa"], ["Mercado Pago", "mercadopago"], ["Mercado Bitcoin", "mercadobitcoin"], ["br.com.bradesco.next", "next"], ["inter", "inter"]]) {
    assertEquals(bankOf(t)?.id, id, t);
  }
  assertEquals([bankOf("WhatsApp"), bankOf(""), bankKey("Carteira Ledger"), bankKey(" "), bankKey("bradesco")], [null, null, "Carteira Ledger", undefined, "bradesco"]);
  assertEquals([accountLabel({ name: "Conta", bank: "bradesco" }), accountLabel({ name: "Conta Bradesco", bank: "bradesco" }), accountLabel({ name: "Conta" })], ["Conta (Bradesco)", "Conta Bradesco", "Conta"]);
});

Deno.test("avisos de outros bancos: compra, Pix, saque e débito automático", () => {
  const t = (title: string, text: string) => parseBank(title, text);
  assertEquals(t("Bradesco", "Compra de R$ 45,90 aprovada no cartão final 1234 em PADARIA EXEMPLO."), { kind: "despesa", on: "cartao", amount: 4590, party: "PADARIA EXEMPLO" });
  assertEquals(t("Bradesco Cartões", "COMPRA APROVADA NO CARTAO FINAL 1234 EM 10/12/2026 14:32. VALOR DE R$ 45,90 PADARIA EXEMPLO CURITIBA."), { kind: "despesa", on: "cartao", amount: 4590, party: "PADARIA EXEMPLO CURITIBA" });
  assertEquals(t("Itaú", "Compra aprovada no seu cartão final 1234 - POSTO EXEMPLO valor R$ 1.150,00 em 10/12, às 14h32."), { kind: "despesa", on: "cartao", amount: 115000, party: "POSTO EXEMPLO" });
  assertEquals(t("Santander", "Compra no cartão final 1234, de R$ 45,90, em 10/12/26, às 14:32, em MERCADO EXEMPLO, aprovada."), { kind: "despesa", on: "cartao", amount: 4590, party: "MERCADO EXEMPLO" });
  assertEquals(t("CAIXA", "Compra aprovada FARMACIA EXEMPLO R$ 45,90 10/12 as 14:32, VISA final 1234. Limite disponível R$ 1.200,00"), { kind: "despesa", on: "cartao", amount: 4590, party: "FARMACIA EXEMPLO" });
  assertEquals(t("BB", "Compra no débito de R$ 12,00 em LANCHONETE EXEMPLO realizada."), { kind: "despesa", on: "conta", amount: 1200, party: "LANCHONETE EXEMPLO" });
  assertEquals(t("Pix recebido", "Você recebeu um Pix de R$ 100,00 de FULANO DE TAL."), { kind: "receita", on: "conta", amount: 10000, party: "FULANO DE TAL" });
  assertEquals(t("Bradesco", "Pix recebido de FULANO DE TAL no valor de R$ 100,00."), { kind: "receita", on: "conta", amount: 10000, party: "FULANO DE TAL" });
  assertEquals(t("Pix enviado", "Pix de R$ 80,00 enviado para CICLANA SOUZA."), { kind: "despesa", on: "conta", amount: 8000, party: "CICLANA SOUZA" });
  assertEquals(t("Bradesco", "Saque de R$ 200,00 realizado."), { kind: "despesa", on: "conta", amount: 20000, party: "SAQUE" });
  assertEquals((t("Bradesco", "Débito automático de R$ 89,90 para CLARO efetuado.") as { party: string }).party, "CLARO");
});

Deno.test("propaganda, recusa e dúvida não viram gasto", () => {
  assertEquals(parseBank("Bradesco", "Crédito pré-aprovado de R$ 10.000,00 esperando por você!"), "ignorar");
  assertEquals(parseBank("Bradesco", "Compra de R$ 45,90 não autorizada no cartão final 1234."), "ignorar");
  assertEquals(parseBank("Bradesco", "Seu limite aumentou para R$ 5.000,00"), "ignorar");
  assertEquals(parseBank("Bradesco", "Sua fatura de R$ 900,00 vence amanhã"), null);
  assertEquals(parseBank("Bradesco", "Movimentação de R$ 9,99"), null);
});

Deno.test("cada aviso vai para a conta do seu banco", () => {
  const go = (app: string | undefined, text: string) => run(item(app, "Aviso", text)).tx?.accountId;
  assertEquals(go("Bradesco", "Compra de R$ 45,90 aprovada no cartão final 1234 em PADARIA."), "brcard");
  assertEquals(go("Bradesco", "Pix de R$ 80,00 enviado para CICLANA SOUZA."), "br");
  assertEquals(go("Nubank", "Compra de R$ 17,93 APROVADA em UBER para o cartão com final 1234."), "nucard");
  // banco sem conta cadastrada, ou aviso sem dizer o banco com duas contas: você escolhe
  assertEquals(run(item("Banco Itaú", "Aviso", "Pix de R$ 80,00 enviado para CICLANA SOUZA.")).status, "revisar");
  assertEquals(run(item(undefined, "Aviso", "Você enviou uma transferência de R$ 4,50 para Fulana.")).status, "revisar");
});

Deno.test("quem tem uma conta só, sem banco marcado, continua como sempre", () => {
  const uma = [acc("c", "conta"), acc("k", "cartao")];
  assertEquals(run(item(undefined, "Transferência enviada", "Você enviou uma transferência de R$ 4,50 para Fulana."), uma).tx?.accountId, "c");
  assertEquals(run(item("Nubank", "Compra", "Compra de R$ 17,93 APROVADA em UBER para o cartão com final 1234."), uma).tx?.accountId, "k");
  assertEquals(accountForBank(uma, "conta", "bradesco"), null); // aviso de um banco que ele não disse que tem
});

Deno.test("Pix de um banco meu para outro meu vira transferência, não gasto + entrada", () => {
  const sai = run(item("Bradesco", "Pix enviado", "Pix de R$ 500,00 enviado para JOSE EXEMPLO DA SILVA.", "ntf_a")).tx!;
  assertEquals([sai.kind, sai.accountId], ["despesa", "br"]);
  const r = run(item("Nubank", "Transferência recebida", "Você recebeu uma transferência de R$ 500,00 de JOSE EXEMPLO DA SILVA.", "ntf_b", when + 60_000), DOIS, [sai]);
  assertEquals([r.tx?.kind, r.tx?.accountId, r.tx?.peerAccountId, r.tx?.amount], ["transferencia", "nu", "br", 50000]);
  assertEquals([r.peer?.id, r.peer?.kind, r.peer?.peerAccountId, r.peer?.amount, r.peer?.transferId === r.tx?.transferId], ["ntf_a", "transferencia", "nu", -50000, true]);
  // outra pessoa mandando o mesmo valor: continua entrada
  const outra = run(item("Nubank", "Transferência recebida", "Você recebeu uma transferência de R$ 500,00 de MARIA OUTRA.", "ntf_c", when + 60_000), DOIS, [sai]);
  assertEquals(outra.tx?.kind, "receita");
});

Deno.test("por banco: conta, investido e cartão separados", () => {
  const g = byBank([...DOIS, acc("cx", "caixinha", "nubank"), acc("x", "carteira")], (id) => (id === "brcard" ? -30000 : id === "nucard" ? 0 : 100000));
  assertEquals(g.map((x) => [x.name, x.money, x.invested, x.debt]), [["Nubank", 100000, 100000, 0], ["Bradesco", 100000, 0, 30000], ["Sem banco", 100000, 0, 0]]);
});
