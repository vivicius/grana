import { assertEquals } from "jsr:@std/assert@1";
import { importedInMonth, importedMonths } from "../src/domain/cleanup.ts";
import type { Tx } from "../src/domain/types.ts";

const tx = (id: string, date: string, source: Tx["source"], transferId?: string): Tx =>
  ({ id, date, amount: -100, accountId: "a", kind: transferId ? "transferencia" : "despesa", categoryId: null, description: id, name: id, status: "ok", source, createdAt: 0, ...(transferId ? { transferId } : {}) });

Deno.test("apaga só o importado do mês, com a outra ponta da transferência", () => {
  const txs = [
    tx("n1", "2026-11-03", "importacao"), tx("n2", "2026-11-30", "importacao", "t1"), tx("p2", "2026-11-30", "importacao", "t1"),
    tx("m1", "2026-11-10", "manual"), tx("d1", "2026-12-01", "importacao"), tx("s1", "2026-11-20", "inicial"),
  ];
  assertEquals(importedInMonth(txs, "2026-11").sort(), ["n1", "n2", "p2"]);
  assertEquals(importedMonths(txs), [{ month: "2026-12", count: 1 }, { month: "2026-11", count: 3 }]);
});
