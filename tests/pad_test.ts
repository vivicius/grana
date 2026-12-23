import { assertEquals } from "jsr:@std/assert@1";
import { evalMoney } from "../src/domain/money.ts";
import { type PadKey, pressKey } from "../src/domain/pad.ts";

const type = (keys: string, from = "") => [...keys].reduce((v, k) => pressKey(v, (k === "<" ? "apaga" : k === "C" ? "limpa" : k) as PadKey).value, from);

Deno.test("teclado: números, vírgula e contas", () => {
  assertEquals([type("15,99"), type("15,99+2"), type("3×4,5"), type("15,999"), type(",5"), type("05"), type("1,,5")], ["15,99", "15,99+2", "3×4,5", "15,99", "0,5", "5", "1,5"]);
  assertEquals([type("10+-5"), type("+5"), type("123<<"), type("123C4")], ["10-5", "5", "1", "4"]);
  assertEquals(evalMoney(type("15,99+2×3")), 2199);
});

Deno.test("teclado: respeita o cursor e o trecho selecionado", () => {
  assertEquals(pressKey("1234", "9", 2), { value: "12934", at: 3 });
  assertEquals(pressKey("1234", "apaga", 1, 3), { value: "14", at: 1 });
  assertEquals(pressKey("50,00", "7", 0, 5), { value: "7", at: 1 });
  assertEquals(pressKey("5,00", "1", 1), { value: "51,00", at: 2 });
});
