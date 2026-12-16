import { assertEquals } from "jsr:@std/assert@1";
import { headersFor } from "../deploy/hosting.ts";

Deno.test("endereço próprio: mesma política da página + não abre dentro de outro site", () => {
  const html = `<meta http-equiv="Content-Security-Policy" content="default-src &#39;self&#39;; object-src &#39;none&#39;">`;
  const h = headersFor(html);
  assertEquals(h[0].headers["Content-Security-Policy"], "default-src 'self'; object-src 'none'; frame-ancestors 'none'");
  assertEquals(h[0].headers["X-Frame-Options"], "DENY");
  assertEquals(h[0].headers["Referrer-Policy"], "strict-origin"); // a chave do Google só vale vindo do site
  assertEquals(h.find((x) => x.glob === "/sw.js")?.headers, { "Cache-Control": "no-cache" });
});
