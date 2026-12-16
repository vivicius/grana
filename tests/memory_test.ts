import { assertEquals } from "jsr:@std/assert@1";
import { categoryForName, knownNames } from "../src/domain/memory.ts";
import { evalMoney } from "../src/domain/money.ts";
import type { Category, Tx } from "../src/domain/types.ts";

const cat = (id: string, name: string, kind: Category["kind"] = "despesa"): Category => ({ id, name, kind, icon: "Tag", color: "cinza", order: 0, limit: null });
const cats = [cat("uber", "Uber"), cat("ali", "Alimentação"), cat("bar", "Bares e saídas"), cat("sal", "Salário", "receita")];
const tx = (name: string, categoryId: string | null, date: string, kind: Tx["kind"] = "despesa"): Tx =>
  ({ id: name + date, date, amount: -100, accountId: "a", kind, categoryId, description: name, name, status: "ok", source: "manual", createdAt: 0 });

Deno.test("nome igual ao de uma categoria escolhe ela", () => {
  assertEquals(categoryForName("uber", [], cats, "despesa"), "uber");
  assertEquals(categoryForName("  Alimentacao ", [], cats, "despesa"), "ali");
  assertEquals(categoryForName("Salário", [], cats, "despesa"), null); // é de entrada, não de gasto
});

Deno.test("lembra a categoria usada da última vez com aquele nome", () => {
  const txs = [tx("Cafézinho", "bar", "2026-11-01"), tx("cafezinho", "ali", "2026-12-10"), tx("Chopp", null, "2026-12-11")];
  assertEquals(categoryForName("CAFEZINHO", txs, cats, "despesa"), "ali");
  assertEquals(categoryForName("Chopp", txs, cats, "despesa"), null);
  assertEquals(categoryForName("Ca", txs, cats, "despesa"), null); // só nome inteiro
  assertEquals(categoryForName("cafezinho", txs, cats, "receita"), null);
});

Deno.test("nomes conhecidos: mais usados primeiro, sem repetir", () => {
  const txs = [tx("Busão", "x", "2026-12-01"), tx("busao", "x", "2026-12-02"), tx("Lanche", "ali", "2026-12-03")];
  assertEquals(knownNames(txs, "despesa"), ["busao", "Lanche"]);
});

Deno.test("contas no valor", () => {
  assertEquals(evalMoney("15,99+2"), 1799);
  assertEquals(evalMoney("15.99 + 2"), 1799);
  assertEquals(evalMoney("3x4,50"), 1350);
  assertEquals(evalMoney("3*4,5+1"), 1450);
  assertEquals(evalMoney("10-2,5"), 750);
  assertEquals(evalMoney("100/3"), 3333);
  assertEquals(evalMoney("1.234,56"), 123456);
  assertEquals(evalMoney("12,5"), 1250);
  assertEquals(evalMoney("2+"), 200); // operador no fim é ignorado (ainda digitando)
  assertEquals(evalMoney("5/0"), null);
  assertEquals(evalMoney("abc"), null);
  assertEquals(evalMoney(""), null);
});
