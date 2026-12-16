// Publica o site montado (pasta dist-web) no Firebase Hosting: https://grana-bdd9a.web.app
// Usa a API do Google direto (sem instalar o firebase-tools). No GitHub Actions o acesso é o mesmo
// do robô: temporário e sem chave guardada (GOOGLE_ACCESS_TOKEN).
//   deno run --allow-net --allow-read --allow-env deploy/hosting.ts dist-web [--seco]
// Aqui também vão os cabeçalhos de segurança que o GitHub Pages não deixa pôr.

const API = "https://firebasehosting.googleapis.com/v1beta1";
const site = Deno.env.get("HOSTING_SITE") || "grana-bdd9a";
const token = Deno.env.get("GOOGLE_ACCESS_TOKEN") || "";
const dir = Deno.args.find((a) => !a.startsWith("--")) ?? "dist-web";
const dry = Deno.args.includes("--seco");

/** Cabeçalhos: a mesma política de conteúdo da página + proibição de abrir o Grana dentro de outro site. */
export function headersFor(indexHtml: string) {
  const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(indexHtml)?.[1];
  if (!meta) throw new Error("index.html sem a política de segurança (CSP)");
  const csp = meta.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const noCache = { "Cache-Control": "no-cache" };
  return [
    {
      glob: "**",
      headers: {
        "Content-Security-Policy": `${csp}; frame-ancestors 'none'`,
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
        "Cross-Origin-Opener-Policy": "same-origin-allow-popups", // a janela de login do Google precisa conversar com o app
      },
    },
    { glob: "/assets/**", headers: { "Cache-Control": "public, max-age=31536000, immutable" } }, // nomes com hash: nunca mudam
    { glob: "/", headers: noCache },
    { glob: "/index.html", headers: noCache },
    { glob: "/sw.js", headers: noCache },
    { glob: "/manifest.webmanifest", headers: noCache },
  ];
}

async function gzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function* walk(root: string, rel = ""): AsyncGenerator<string> {
  for await (const e of Deno.readDir(`${root}${rel}`)) {
    const p = `${rel}/${e.name}`;
    if (e.isDirectory) yield* walk(root, p);
    else if (e.isFile) yield p;
  }
}

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url.startsWith("http") ? url : `${API}/${url}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const why = err?.error?.status ?? "";
    const hint = res.status === 403 ? " (a conta grana-robo precisa do papel Firebase Hosting Admin)"
      : res.status === 404 ? " (o Hosting precisa ser ativado uma vez no console do Firebase)" : "";
    throw new Error(`Hosting ${method} ${url.split("?")[0].replace(/^.*\/v1beta1\//, "")}: ${res.status} ${why}${hint}`);
  }
  return res.status === 204 ? null : res.json();
}

if (import.meta.main) {
  const files: Record<string, string> = {};
  const byHash = new Map<string, Uint8Array<ArrayBuffer>>();
  for await (const path of walk(dir)) {
    const gz = await gzip(await Deno.readFile(`${dir}${path}`));
    const h = hex(await crypto.subtle.digest("SHA-256", gz));
    files[path] = h;
    byHash.set(h, gz);
  }
  const headers = headersFor(await Deno.readTextFile(`${dir}/index.html`));
  console.log(`${Object.keys(files).length} arquivos para ${site}.web.app`);
  if (dry) {
    console.log(JSON.stringify(headers[0].headers, null, 2));
    Deno.exit(0);
  }
  if (!token) throw new Error("falta GOOGLE_ACCESS_TOKEN");

  const version = await call("POST", `sites/${site}/versions`, { config: { headers } });
  const pop = await call("POST", `${version.name}:populateFiles`, { files });
  const need: string[] = pop.uploadRequiredHashes ?? [];
  for (const h of need) {
    const res = await fetch(`${pop.uploadUrl}/${h}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: byHash.get(h)!,
    });
    if (!res.ok) throw new Error(`envio de arquivo falhou: ${res.status}`);
  }
  await call("PATCH", `${version.name}?update_mask=status`, { status: "FINALIZED" });
  await call("POST", `sites/${site}/releases?versionName=${encodeURIComponent(version.name)}`, {});
  console.log(`publicado em https://${site}.web.app (${need.length} arquivos novos)`);
}
