import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { parseBackup } from "../src/data/backup.ts";
import { CATEGORIES, RULES, seedRows } from "../src/data/seed.ts";
import { buildInvoices } from "../src/domain/card.ts";
import { monthSummary } from "../src/domain/balances.ts";
import type { Account, Tx } from "../src/domain/types.ts";

Deno.test("semente pública: só categorias e regras genéricas, todas apontando para categorias que existem", () => {
  assertEquals(Object.keys(seedRows()).sort(), ["categories", "rules"]);
  const cats = new Set(CATEGORIES.map((c) => c.id));
  for (const r of RULES) assertEquals(cats.has(r.categoryId!), true, r.id);
});

Deno.test("backup: importa listas, descarta apagados e campos de sincronização", () => {
  const b = parseBackup(JSON.stringify({
    formato: "grana-backup-1",
    accounts: [{ id: "a1", name: "X", u: 123 }],
    txs: [{ id: "t1", amount: -100 }, { id: "t2", del: true }],
    inbox: [{ id: "i1" }],
    settings: { theme: "dark", fcmTokens: ["segredo"], notified: { x: 1 } },
  }));
  assertEquals(b.rows.accounts, [{ id: "a1", name: "X" }]);
  assertEquals(b.rows.txs, [{ id: "t1", amount: -100 }]);
  assertEquals(b.rows.inbox, undefined);
  assertEquals(b.settings, { theme: "dark" });
  assertEquals(b.total, 2);
});

Deno.test("backup: recusa arquivo estranho", () => {
  assertThrows(() => parseBackup("não é json"));
  assertThrows(() => parseBackup(JSON.stringify({ txs: [{ id: "a/b" }] })));
  assertThrows(() => parseBackup(JSON.stringify({ txs: "x" })));
  assertThrows(() => parseBackup(JSON.stringify({ outra: [] })));
});

// O arquivo pessoal (fora do repositório) só é conferido na máquina do Vini.
const PRIVATE = "C:/Financas-segredos/grana-inicio.json";
const hasPrivate = (() => { try { Deno.statSync(PRIVATE); return true; } catch { return false; } })();

Deno.test({ name: "arquivo inicial pessoal: confere com os totais anotados nele", ignore: !hasPrivate, fn: () => {
  const raw = JSON.parse(Deno.readTextFileSync(PRIVATE));
  const want = raw.conferir as { patrimonio: number; fatura: { mes: string; vence: string; total: number } };
  const b = parseBackup(JSON.stringify(raw));
  const accounts = b.rows.accounts as unknown as Account[];
  const txs = b.rows.txs as unknown as Tx[];
  const card = accounts.find((a) => a.type === "cartao")!;
  const open = buildInvoices(card, txs, want.fatura.vence).find((i) => i.month === want.fatura.mes)!;
  assertEquals([open.due, open.total], [want.fatura.vence, want.fatura.total]);
  assertEquals(accounts.reduce((s, a) => s + a.initial, 0), want.patrimonio);
  assertEquals(monthSummary(want.fatura.mes, accounts, txs).expense, want.fatura.total); // conta no mês do vencimento, por categoria
  const ids = new Set([...accounts.map((a) => a.id), ...(b.rows.categories ?? []).map((c) => c.id)]);
  for (const x of [...(b.rows.bills ?? []), ...(b.rows.shortcuts ?? [])] as unknown as { id: string; accountId: string; categoryId: string }[]) {
    assertEquals(ids.has(x.accountId) && ids.has(x.categoryId), true, x.id);
  }
} });
