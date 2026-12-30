import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { senderEmail, validateItem } from "../claude-task/items.ts";

Deno.test("boleto: limpa o código de barras e exige centavos inteiros", () => {
  const b = validateItem({ id: "mail_18c2f0a1b2", type: "boleto", payee: "Distribuidora de Luz", amount: 18745, dueDate: "2027-01-28", emailFrom: "Luz <Contas@Luz.example>", emailSubject: "Sua conta", barcode: "83620000001-1 87450109000-0 12345678901-2 34567890123-4" }, 5);
  assertEquals([b.payee, b.amount, b.dueDate, b.barcode?.length, b.createdAt], ["Distribuidora de Luz", 18745, "2027-01-28", 48, 5]);
  assertThrows(() => validateItem({ id: "mail_18c2f0a1b2", type: "boleto", payee: "Distribuidora de Luz", emailFrom: "a@b.example", amount: 187.45 }, 0));
  assertThrows(() => validateItem({ id: "mail_x/../y", type: "boleto", payee: "Distribuidora de Luz", emailFrom: "a@b.example" }, 0));
});

Deno.test("extrato: só .csv/.ofx com conteúdo", () => {
  const e = validateItem({ id: "mail_abcd1234", type: "extrato", fileName: "NU_2026-12.csv", content: "date,title,amount\n" }, 1);
  assertEquals(e.type, "extrato");
  assertThrows(() => validateItem({ id: "mail_abcd1234", type: "extrato", fileName: "fatura.pdf", content: "x" }, 0));
  assertThrows(() => validateItem({ id: "mail_abcd1234", type: "outro" }, 0));
});

Deno.test("boleto: leva o endereço de quem mandou (o nome não vale) e recusa sem ele", () => {
  const raw = { id: "mail_18c2f0a1b2", type: "boleto", payee: "Distribuidora de Luz", emailSubject: "Sua conta" };
  assertEquals(validateItem({ ...raw, emailFrom: "Luz <Contas@Luz.example>" }, 0).emailSubject, "contas@luz.example · Sua conta");
  assertEquals(senderEmail('"contas@luz.example" <golpe@outro.example>'), "golpe@outro.example");
  assertThrows(() => validateItem(raw, 0), Error, "emailFrom");
  assertThrows(() => validateItem({ ...raw, emailFrom: "Distribuidora de Luz" }, 0), Error, "emailFrom");
});
