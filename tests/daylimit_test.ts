import { assertEquals } from "jsr:@std/assert@1";
import { daySpent, dayLimitNote, progressBar, setDayLimit } from "../src/domain/daylimit.ts";
import type { Tx } from "../src/domain/types.ts";

const tx = (p: Partial<Tx>): Tx => ({ id: Math.random().toString(), date: "2026-12-16", amount: -1000, accountId: "c", kind: "despesa", categoryId: null, description: "", name: "x", status: "ok", source: "manual", createdAt: 1, ...p });

Deno.test("soma o que saiu no dia, de qualquer conta e categoria", () => {
  const txs = [
    tx({ amount: -2500 }), tx({ amount: -1793, accountId: "cartao", source: "notificacao" }),
    tx({ amount: -9990, source: "conta" }), tx({ amount: -500, source: "robo" }), // conta paga e débito automático não contam
    tx({ amount: -3000, kind: "transferencia" }), tx({ amount: 5000, kind: "receita" }),
    tx({ amount: -700, date: "2026-12-15" }), tx({ amount: -100, status: "previsto" }),
  ];
  assertEquals(daySpent(txs, "2026-12-16"), 4293);
});

Deno.test("barra e texto da notificação", () => {
  assertEquals(progressBar(0), "▱▱▱▱▱▱▱▱▱▱");
  assertEquals(progressBar(62), "▰▰▰▰▰▰▱▱▱▱");
  assertEquals(progressBar(150), "▰▰▰▰▰▰▰▰▰▰");
  assertEquals(dayLimitNote(6200, 10000), { title: "Limite de hoje", body: "▰▰▰▰▰▰▱▱▱▱ 62%\nR$ 62,00 de R$ 100,00 · sobra R$ 38,00" });
  assertEquals(dayLimitNote(8500, 10000).title, "Perto do limite de hoje");
  assertEquals(dayLimitNote(11200, 10000), { title: "Passou do limite de hoje", body: "▰▰▰▰▰▰▰▰▰▰ 112%\nR$ 112,00 de R$ 100,00 · passou R$ 12,00" });
});

Deno.test("guardar limite: troca, tira e esquece os velhos", () => {
  const prev = { "2026-10-01": 5000, "2026-12-10": 8000, "2026-12-16": 10000 };
  assertEquals(setDayLimit(prev, "2026-12-16", 15000, "2026-12-16"), { "2026-12-10": 8000, "2026-12-16": 15000 });
  assertEquals(setDayLimit(prev, "2026-12-16", null, "2026-12-16"), { "2026-12-10": 8000 });
});
