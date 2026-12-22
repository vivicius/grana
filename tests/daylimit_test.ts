import { assertEquals } from "jsr:@std/assert@1";
import { dayBalance, dayLimitNote, dayLimitOf, progressBar, setDayLimit } from "../src/domain/daylimit.ts";
import type { Category, Tx } from "../src/domain/types.ts";

const cats = [["sal", "Salário"], ["pix", "Pix recebido"]].map(([id, name]) => ({ id, name, icon: "", color: "", kind: "receita", limit: null, order: 0 })) as Category[];
const daySpent = (txs: Tx[], date: string, from: number | null = null) => dayBalance(txs, date, from, cats).spent;
const tx = (p: Partial<Tx>): Tx => ({ id: Math.random().toString(), date: "2026-12-16", amount: -1000, accountId: "c", kind: "despesa", categoryId: null, description: "", name: "x", status: "ok", source: "manual", createdAt: 1, ...p });

Deno.test("soma o que saiu no dia, de qualquer conta e categoria", () => {
  const txs = [
    tx({ amount: -2500 }), tx({ amount: -1793, accountId: "cartao", source: "notificacao" }),
    tx({ amount: -9990, source: "conta" }), tx({ amount: -500, source: "robo" }), // conta paga e débito automático não contam
    tx({ amount: -3000, kind: "transferencia" }), tx({ amount: 5000, kind: "transferencia" }),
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
  assertEquals(setDayLimit(prev, "2026-12-16", 15000, "2026-12-16"), { "2026-12-10": { cents: 8000, from: null }, "2026-12-16": { cents: 15000, from: null } });
  assertEquals(setDayLimit(prev, "2026-12-16", null, "2026-12-16"), { "2026-12-10": { cents: 8000, from: null } });
  assertEquals(setDayLimit(prev, "2026-12-16", 5000, "2026-12-16", 1234)["2026-12-16"], { cents: 5000, from: 1234 });
});

Deno.test("limite desde agora: o que foi gasto antes de ligar fica de fora", () => {
  const txs = [tx({ amount: -4000, createdAt: 100 }), tx({ amount: -1500, createdAt: 500 }), tx({ amount: -300, createdAt: 900 })];
  assertEquals(daySpent(txs, "2026-12-16"), 5800); // o dia todo
  assertEquals(daySpent(txs, "2026-12-16", 500), 1800); // desde a hora em que ligou
  assertEquals(dayLimitOf({ "2026-12-16": 9000 }, "2026-12-16"), { cents: 9000, from: null }); // formato antigo = o dia todo
  assertEquals(dayLimitOf({ "2026-12-16": { cents: 9000, from: 500 } }, "2026-12-16"), { cents: 9000, from: 500 });
  assertEquals(dayLimitOf({}, "2026-12-16"), null);
});

Deno.test("amigos devolvem a parte deles: o limite conta só o balanço", () => {
  const gasto = tx({ amount: -8000, createdAt: 500 });
  const pix = tx({ amount: 4000, kind: "receita", categoryId: "pix", source: "notificacao", createdAt: 900 });
  assertEquals(dayBalance([gasto, pix], "2026-12-16", null, cats), { out: 8000, back: 4000, spent: 4000 });
  assertEquals(daySpent([gasto, { ...pix, amount: 9000 }], "2026-12-16"), 0); // nunca fica negativo
  assertEquals(daySpent([gasto, { ...pix, date: "2026-12-17" }], "2026-12-16"), 8000); // caiu em outro dia
  assertEquals(daySpent([gasto, { ...pix, createdAt: 100 }], "2026-12-16", 500), 8000); // antes de ligar o limite
  assertEquals(daySpent([gasto, { ...pix, categoryId: "sal" }], "2026-12-16"), 8000); // salário não aumenta o limite
  assertEquals(daySpent([gasto, { ...pix, name: "Mesada" }], "2026-12-16"), 8000);
});
