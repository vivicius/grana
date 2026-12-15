// Robô do Grana (roda no GitHub Actions).
//   deno run --allow-net --allow-env robot/main.ts market   -> a cada 30 min: painel Mercado (+ aviso do Bitcoin)
//   deno run --allow-net --allow-env robot/main.ts daily    -> 23:40: rendimentos, débito automático, avisos
//   acrescente --seco para só mostrar o que faria, sem gravar nem notificar.
// Segredos: FIREBASE_SA (JSON da conta de serviço), OWNER_UID (o seu UID). Opcional: BRAPI_TOKEN.
import type { Account, Bill, BillInstance, Category, Market, Settings, Tx } from "../src/domain/types.ts";
import { today as todayFn } from "../src/domain/dates.ts";
import { sendAll } from "./fcm.ts";
import { Firestore } from "./firestore.ts";
import { accessToken, type ServiceAccount } from "./google.ts";
import { markNotified, type Note, pickNotes, planDaily, planMarketNotes } from "./plan.ts";
import { countBy, safe } from "./safe.ts";
import { fetchMarket } from "./sources.ts";

const job = Deno.args.find((a) => !a.startsWith("--")) ?? "market";
const dry = Deno.args.includes("--seco");
const sa: ServiceAccount = JSON.parse(Deno.env.get("FIREBASE_SA") ?? "null");
const uid = Deno.env.get("OWNER_UID") ?? "";
if (!sa?.private_key || !uid) throw new Error("Faltam os segredos FIREBASE_SA e OWNER_UID.");

try {

  const token = await accessToken(sa, ["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/firebase.messaging"]);
  const db = new Firestore(sa.project_id, token);
  const me = `users/${uid}`;
  const now = Date.now();
  const today = todayFn(new Date(now));

  const settings = await db.get<Settings>(`${me}/meta/settings`);
  if (!settings?.seededAt) throw new Error("O app ainda não foi aberto com essa conta (users/OWNER_UID/meta/settings não existe). Confira o OWNER_UID.");

  async function notify(notes: Note[]) {
    const fresh = pickNotes(notes, settings);
    if (!fresh.length) return;
    // o texto dos avisos tem valores: nunca no registro (ele é público)
    console.log(`avisos: ${fresh.length}`);
    if (dry) return;
    const devices = settings!.fcmTokens ?? [];
    const dead = devices.length ? await sendAll(sa.project_id, token, devices, fresh) : [];
    const patch: Record<string, unknown> = { notified: markNotified(settings!.notified, fresh.map((n) => n.key), now) };
    const fields = ["notified"];
    if (dead.length) { patch.fcmTokens = devices.filter((d) => !dead.includes(d)); fields.push("fcmTokens"); }
    await db.commit([{ path: `${me}/meta/settings`, data: patch, fields }]);
  }

  if (job === "market") {
    const accounts = await db.list<Account>(`${me}/accounts`);
    const tickers = [...new Set(accounts.filter((a) => a.type === "acao" && a.ticker && !a.archived).map((a) => a.ticker!))];
    const prev = await db.get<Market>(`${me}/meta/market`);
    const market = await fetchMarket(prev, tickers, now);
    console.log(`mercado: BTC US$ ${market.btc?.usd ?? "?"} (${market.btc?.ch24?.toFixed(1) ?? "?"}% 24h), CDI ${market.cdi?.annualPct ?? "?"}%, dólar ${market.usdbrl ?? "?"}, ${market.news?.length ?? 0} notícias`);
    if (!dry) await db.commit([{ path: `${me}/meta/market`, data: market as unknown as Record<string, unknown> }]);
    await notify(planMarketNotes(market, today));
  } else if (job === "daily") {
    const [accounts, txs, bills, billInstances, categories, market] = await Promise.all([
      db.list<Account>(`${me}/accounts`), db.list<Tx>(`${me}/txs`), db.list<Bill>(`${me}/bills`),
      db.list<BillInstance>(`${me}/billInstances`), db.list<Category>(`${me}/categories`), db.get<Market>(`${me}/meta/market`),
    ]);
    const { writes, notes } = planDaily({ accounts, txs, bills, billInstances, categories, settings, market }, today, now);
    console.log(`dia ${today}: ${writes.length} gravações`, countBy(writes, (w) => w.col));
    if (!dry && writes.length) await db.commit(writes.map((w) => ({ path: `${me}/${w.col}/${w.data.id}`, data: w.data, stamp: true })));
    await notify(notes);
  } else {
    throw new Error(`job desconhecido: ${job} (use market ou daily)`);
  }
} catch (e) {
  // mensagem limpa: o registro do GitHub Actions é público
  console.error(`o robô falhou: ${safe((e as Error).message)}`);
  Deno.exit(1);
}
