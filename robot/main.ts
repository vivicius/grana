// Robô do Grana (roda no GitHub Actions).
//   deno run --allow-net --allow-env robot/main.ts market   -> a cada 30 min: painel Mercado (+ aviso do Bitcoin)
//   deno run --allow-net --allow-env robot/main.ts daily    -> 23:40: rendimentos, débito automático, avisos
//   deno run --allow-net --allow-env robot/main.ts celular  -> a cada 5 min: notificações do Nubank viram lançamento + aviso sem som
//   acrescente --seco para só mostrar o que faria, sem gravar nem notificar.
// No GitHub Actions o login é sem chave (federação de identidade): o Actions recebe um acesso temporário da
// conta grana-robo e passa em GOOGLE_ACCESS_TOKEN + FIREBASE_PROJECT. Para rodar no PC, use FIREBASE_SA (JSON).
// Sempre: OWNER_UID (o seu UID). Opcional: BRAPI_TOKEN.
import type { Account, Bill, BillInstance, Category, InboxItem, Market, Rule, Settings, Tx } from "../src/domain/types.ts";
import { today as todayFn } from "../src/domain/dates.ts";
import { sendAll } from "./fcm.ts";
import { Firestore } from "./firestore.ts";
import { accessToken, type ServiceAccount } from "./google.ts";
import { markNotified, type Note, pickNotes, planDaily, planMarketNotes, planPhone } from "./plan.ts";
import { countBy, safe } from "./safe.ts";
import { fetchMarket } from "./sources.ts";

const job = Deno.args.find((a) => !a.startsWith("--")) ?? "market";
const dry = Deno.args.includes("--seco");
const sa: ServiceAccount | null = JSON.parse(Deno.env.get("FIREBASE_SA") || "null");
const project = Deno.env.get("FIREBASE_PROJECT") || sa?.project_id || "";
const given = Deno.env.get("GOOGLE_ACCESS_TOKEN") || "";
const uid = Deno.env.get("OWNER_UID") ?? "";
if ((!given && !sa?.private_key) || !project || !uid) throw new Error("Faltam o acesso do Google (GOOGLE_ACCESS_TOKEN + FIREBASE_PROJECT, ou FIREBASE_SA) e o OWNER_UID.");

try {

  const token = given || await accessToken(sa!, ["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/firebase.messaging"]);
  const db = new Firestore(project, token);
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
    const dead = devices.length ? await sendAll(project, token, devices, fresh) : [];
    const keys = fresh.filter((n) => n.mark !== false).map((n) => n.key);
    if (!keys.length && !dead.length) return;
    const patch: Record<string, unknown> = { notified: markNotified(settings!.notified, keys, now) };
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
  } else if (job === "celular") {
    // diagnóstico (só contagens, o registro é público): o que mexeu na caixa na última hora
    const all = await db.listAll(`${me}/inbox`);
    const lastHour = all.filter((o) => typeof o.u === "number" && (o.u as number) > now - 3600_000);
    console.log(`caixa na última hora: ${lastHour.length} mexidas, ${lastHour.filter((o) => o.del).length} já tiradas (lançadas ou ignoradas)`);
    // o MacroDroid grava sem "createdAt": vale a hora em que chegou no servidor ("u")
    const inbox = (await db.list<InboxItem & { u?: number }>(`${me}/inbox`))
      .filter((i) => i.type === "notificacao")
      .map((i) => ({ ...i, createdAt: i.createdAt ?? i.u ?? now }));
    console.log(`notificações do celular: ${inbox.length}`);
    if (inbox.length) {
      const [accounts, txs, rules, categories, bills, billInstances] = await Promise.all([
        db.list<Account>(`${me}/accounts`), db.list<Tx>(`${me}/txs`), db.list<Rule>(`${me}/rules`), db.list<Category>(`${me}/categories`),
        db.list<Bill>(`${me}/bills`), db.list<BillInstance>(`${me}/billInstances`),
      ]);
      const plan = planPhone({ accounts, txs, rules, categories, inbox, settings, bills, billInstances }, today);
      console.log(`lançados: ${plan.txs.length}, para revisar: ${inbox.length - plan.removes.length}, contas atualizadas: ${plan.bills.length}`);
      if (!dry) {
        await db.commit([
          ...plan.txs.map((t) => ({ path: `${me}/txs/${t.id}`, data: t as Tx & Record<string, unknown>, stamp: true })),
          ...plan.bills.map((b) => ({ path: `${me}/billInstances/${b.id}`, data: b as BillInstance & Record<string, unknown>, stamp: true })),
          ...plan.removes.map((id) => ({ path: `${me}/inbox/${id}`, data: { del: true }, stamp: true })), // lápide, como o app faz
        ]);
      }
      await notify(plan.notes);
    }
  } else if (job === "teste") {
    // manda uma notificação para todos os aparelhos ligados, sem passar pelas preferências
    const devices = settings.fcmTokens ?? [];
    console.log(`aparelhos com notificação: ${devices.length}`);
    if (devices.length && !dry) {
      const note: Note = { key: `teste_${now}`, kind: "bills", title: "Grana", body: "Notificações funcionando neste aparelho.", url: "./#/inicio", tag: "teste" };
      const dead = await sendAll(project, token, devices, [note]);
      console.log(`enviadas: ${devices.length - dead.length}, aparelhos que não existem mais: ${dead.length}`);
    }
  } else {
    throw new Error(`job desconhecido: ${job} (use market, daily, celular ou teste)`);
  }
} catch (e) {
  // mensagem limpa: o registro do GitHub Actions é público
  console.error(`o robô falhou: ${safe((e as Error).message)}`);
  Deno.exit(1);
}
