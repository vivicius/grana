import { assertEquals } from "jsr:@std/assert@1";
import { installmentGroup, parseInstallment, projectInstallments } from "../src/domain/installments.ts";
import type { Tx } from "../src/domain/types.ts";

Deno.test("parseInstallment reconhece os formatos do Nubank", () => {
  assertEquals(parseInstallment("Amazon - Parcela 2/10"), { base: "Amazon", n: 2, total: 10 });
  assertEquals(parseInstallment("MERCADOLIVRE*LOJA - Parcela 1/3"), { base: "MERCADOLIVRE*LOJA", n: 1, total: 3 });
  assertEquals(parseInstallment("Loja parcela 03/12"), { base: "Loja", n: 3, total: 12 });
  assertEquals(parseInstallment("Ifood *Ifood"), null);
  assertEquals(parseInstallment("Algo - Parcela 5/3"), null);
});

Deno.test("projeção das parcelas: datas mês a mês, previsto e ids estáveis", () => {
  const first: Tx = {
    id: "x", date: "2026-12-10", amount: -5000, accountId: "card", kind: "despesa", categoryId: "c",
    description: "Loja - Parcela 1/3", name: "Loja", status: "ok", source: "importacao", createdAt: 0,
    installment: { group: installmentGroup("Loja", 3, 5000), n: 1, total: 3 },
  };
  const a = projectInstallments(first, 3, 2);
  const b = projectInstallments(first, 3, 2);
  assertEquals(a.map((t) => t.date), ["2027-01-10", "2027-02-10"]);
  assertEquals(a.map((t) => t.status), ["previsto", "previsto"]);
  assertEquals(a.map((t) => t.installment!.n), [2, 3]);
  assertEquals(a.map((t) => t.id), b.map((t) => t.id));
  assertEquals(a[0].id, `inst_${first.installment!.group}_2`);
  assertEquals(a[0].description, "Loja - Parcela 2/3");
});

Deno.test("mesmo grupo para a mesma compra, independentemente de maiúsculas", () => {
  assertEquals(installmentGroup("Loja", 3, 5000), installmentGroup("LOJA ", 3, 5000));
});

Deno.test("datas no fim do mês não pulam mês", () => {
  const first: Tx = {
    id: "x", date: "2026-01-31", amount: -100, accountId: "card", kind: "despesa", categoryId: null,
    description: "Y - Parcela 1/3", name: "Y", status: "ok", source: "manual", createdAt: 0,
    installment: { group: "g", n: 1, total: 3 },
  };
  assertEquals(projectInstallments(first, 3, 2).map((t) => t.date), ["2026-02-28", "2026-03-31"]);
});
