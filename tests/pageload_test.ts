import { assertEquals } from "jsr:@std/assert@1";
import { canReload } from "../src/domain/reload.ts";

Deno.test("página que não baixou: recarrega uma vez e não fica repetindo", () => {
  const now = 1_000_000;
  assertEquals(canReload(null, now), true);
  assertEquals(canReload(String(now - 5_000), now), false);
  assertEquals(canReload(String(now - 60_000), now), true);
});
