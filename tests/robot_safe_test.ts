import { assertEquals } from "jsr:@std/assert@1";
import { countBy, safe } from "../robot/safe.ts";

Deno.test("registros públicos: sem endereço, sem caminho de documento", () => {
  const m = safe("404 https://query1.finance.yahoo.com/v8/finance/chart/ABCD34.SA?x=1");
  assertEquals(m.includes("ABCD34"), false);
  const f = safe('Firestore POST https://firestore.googleapis.com/v1/x: 409 {"message":"Document already exists: projects/p/databases/(default)/documents/users/abc/txs/yield_caixinha_x"}');
  assertEquals(f.includes("yield_caixinha_x"), false);
  assertEquals(f.includes("abc"), false);
  assertEquals(safe("users/uid123/accounts/minha_conta falhou").includes("minha_conta"), false);
});

Deno.test("resumo das gravações só com contagens", () => {
  assertEquals(countBy([{ c: "txs" }, { c: "txs" }, { c: "billInstances" }], (x) => x.c), { txs: 2, billInstances: 1 });
});

Deno.test("robô: o id vem do nome do documento quando o app não grava o campo", async () => {
  const { rowOf } = await import("../robot/firestore.ts");
  const row = rowOf({ name: "projects/p/databases/(default)/documents/users/u/accounts/conta_x", fields: { name: { stringValue: "Conta" } } });
  assertEquals(row, { name: "Conta", id: "conta_x" });
  assertEquals(rowOf({ name: "x/y/z", fields: { id: { stringValue: "z" } } }).id, "z");
});
