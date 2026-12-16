// Entrega boletos e extratos na caixa de entrada do Grana, entrando como "carteiro".
// Pelas regras do Firestore o carteiro só pode CRIAR itens na caixa de entrada: não lê, não altera, não apaga.
//
//   deno run --allow-net --allow-read --allow-env claude-task/inbox.ts C:\caminho\itens.json
//
// itens.json = lista de itens (formato em PROMPT.md). Para extrato, pode mandar "file" com o caminho do .csv
// em vez de "content". Credenciais: C:\Financas-segredos\carteiro.json (fora do repositório e do OneDrive).
import { encodeFields } from "../robot/codec.ts";
import { validateItem } from "./items.ts";

interface Cfg { apiKey: string; projectId: string; ownerUid: string; email: string; password: string; site?: string }
const CFG_PATH = Deno.env.get("GRANA_CARTEIRO") ?? "C:/Financas-segredos/carteiro.json";

const file = Deno.args[0];
if (!file) throw new Error("Uso: inbox.ts itens.json");
const cfg: Cfg = JSON.parse(await Deno.readTextFile(CFG_PATH));
const site = cfg.site ?? "https://grana-bdd9a.web.app/";
const raw: Record<string, unknown>[] = JSON.parse(await Deno.readTextFile(file));
if (!Array.isArray(raw)) throw new Error("itens.json tem que ser uma lista");

const now = Date.now();
const items = [];
for (const r of raw) {
  if (r.type === "extrato" && typeof r.file === "string" && !r.content) {
    const bytes = await Deno.readFile(r.file);
    let text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (text.includes("\uFFFD")) text = new TextDecoder("latin1").decode(bytes);
    r.content = text;
    r.fileName ??= r.file.split(/[\\/]/).pop();
    delete r.file;
  }
  items.push(validateItem(r, now));
}

// entra como carteiro (o Referer bate com a restrição da chave, se houver)
const login = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${cfg.apiKey}`, {
  method: "POST",
  headers: { "content-type": "application/json", referer: site },
  body: JSON.stringify({ email: cfg.email, password: cfg.password, returnSecureToken: true }),
});
if (!login.ok) throw new Error(`login do carteiro falhou: ${login.status} ${await login.text()}`);
const { idToken } = await login.json();

const root = `projects/${cfg.projectId}/databases/(default)/documents`;
let ok = 0, already = 0;
for (const it of items) {
  const res = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
    method: "POST",
    headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json", referer: site },
    body: JSON.stringify({
      writes: [{
        update: { name: `${root}/users/${cfg.ownerUid}/inbox/${it.id}`, fields: encodeFields(it as unknown as Record<string, unknown>) },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: "u", setToServerValue: "REQUEST_TIME" }],
      }],
    }),
  });
  if (res.ok) { ok++; console.log(`entregue: ${it.id} (${it.type}${it.type === "boleto" ? ` ${it.payee}` : ` ${it.fileName}`})`); continue; }
  const text = await res.text();
  if (text.includes("FAILED_PRECONDITION") || text.includes("ALREADY_EXISTS") || res.status === 403) {
    already++; console.log(`já estava lá (ou recusado): ${it.id}`);
  } else {
    throw new Error(`falhou ${it.id}: ${res.status} ${text.slice(0, 300)}`);
  }
}
console.log(`pronto: ${ok} entregues, ${already} já existiam`);
