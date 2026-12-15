import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { validateItem } from "../claude-task/items.ts";

Deno.test("boleto: limpa o código de barras e exige centavos inteiros", () => {
  const b = validateItem({ id: "mail_18c2f0a1b2", type: "boleto", payee: "Distribuidora de Luz", amount: 18745, dueDate: "2027-01-28", barcode: "83620000001-1 87450109000-0 12345678901-2 34567890123-4" }, 5);
  assertEquals([b.payee, b.amount, b.dueDate, b.barcode?.length, b.createdAt], ["Distribuidora de Luz", 18745, "2027-01-28", 48, 5]);
  assertThrows(() => validateItem({ id: "mail_18c2f0a1b2", type: "boleto", payee: "Distribuidora de Luz", amount: 187.45 }, 0));
  assertThrows(() => validateItem({ id: "mail_x/../y", type: "boleto", payee: "Distribuidora de Luz" }, 0));
});

Deno.test("extrato: só .csv/.ofx com conteúdo", () => {
  const e = validateItem({ id: "mail_abcd1234", type: "extrato", fileName: "NU_2026-12.csv", content: "date,title,amount\n" }, 1);
  assertEquals(e.type, "extrato");
  assertThrows(() => validateItem({ id: "mail_abcd1234", type: "extrato", fileName: "fatura.pdf", content: "x" }, 0));
  assertThrows(() => validateItem({ id: "mail_abcd1234", type: "outro" }, 0));
});
