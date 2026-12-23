// Robô do Grana (roda no GitHub Actions).
//   deno run --allow-net --allow-env robot/main.ts market   -> a cada 30 min: painel Mercado (+ aviso do Bitcoin)
//   deno run --allow-net --allow-env robot/main.ts daily    -> 23:40: rendimentos, débito automático, avisos
//   deno run --allow-net --allow-env robot/main.ts celular  -> a cada 5 min: notificações dos bancos viram lançamento + aviso sem som
//   acrescente --seco para só mostrar o que faria, sem gravar nem notificar.
// No GitHub Actions o login é sem chave (federação de identidade): o Actions recebe um acesso temporário da
// conta grana-robo e passa em GOOGLE_ACCESS_TOKEN + FIREBASE_PROJECT. Para rodar no PC, use FIREBASE_SA (JSON).
// Sempre: OWNER_UID (o seu UID). Opcional: BRAPI_TOKEN.
// Atende todo mundo que usa o app: cada pasta users/<uid> do banco (só entra nele quem as regras do Firebase deixam).
// O erro de uma pessoa não para as outras.
import type { Account, Bill, BillInstance, Category, InboxItem, Market, Rule, Settings, Tx } from "../src/domain/types.ts";
import { today as todayFn } from "../src/domain/dates.ts";
import { sendAll } from "./fcm.ts";
import { Firestore } from "./firestore.ts";
import { accessToken, type ServiceAccount } from "./google.ts";
import { marketFor, markNotified, type Note, pickNotes, planDaily, planMarketNotes, planPhone, wantedOf } from "./plan.ts";
import { countBy, safe } from "./safe.ts";
import { fetchMarket } from "./sources.ts";

const job = Deno.args.find((a) => !a.startsWith("--")) ?? "market";
const dry = Deno.args.includes("--seco");
const sa: ServiceAccount | null = JSON.parse(Deno.env.get("FIREBASE_SA") || "null");
const project = Deno.env.get("FIREBASE_PROJECT") || sa?.project_id || "";
const given = Deno.env.get("GOOGLE_ACCESS_TOKEN") || "";
const owner = Deno.env.get("OWNER_UID") ?? "";
if ((!given && !sa?.private_key) || !project || !owner) throw new Error("Faltam o acesso do Google (GOOGLE_ACCESS_TOKEN + FIREBASE_PROJECT, ou FIREBASE_SA) e o OWNER_UID.");

interface Person { me: string; mine: boolean; settings: Settings }

try {
  const token = given || await accessToken(sa!, ["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/firebase.messaging"]);
  const db = new Firestore(project, token);
  const now = Date.now();
  const today = todayFn(new Date(now));

  const ids = await db.ids("users").catch(() => [owner]);
  const people: Person[] = [];
  for (const uid of new Set([owner, ...ids])) {
    const settings = await db.get<Settings>(`users/${uid}/meta/settings`);
    if (settings?.seededAt) people.push({ me: `users/${uid}`, mine: uid === owner, settings });
    else if (uid === owner) throw new Error("O app ainda não foi aberto com essa conta (users/OWNER_UID/meta/settings não existe). Confira o OWNER_UID.");
  }
  console.log(`pessoas: ${people.length}`);

  async function notify(p: Person, notes: Note[]) {
    const { settings, me } = p;
    const fresh = pickNotes(notes, settings);
    if (!fresh.length) return;
    // o texto dos avisos tem valores: nunca no registro (ele é público)
    console.log(`avisos: ${fresh.length}`);
    if (dry) return;
    const devices = settings.fcmTokens ?? [];
    const dead = devices.length ? await sendAll(project, token, devices, fresh) : [];
    const keys = fresh.filter((n) => n.mark !== false).map((n) => n.key);
    if (!keys.length && !dead.length) return;
    const patch: Record<string, unknown> = { notified: markNotified(settings.notified, keys, now) };
    const fields = ["notified"];
    if (dead.length) { patch.fcmTokens = devices.filter((d) => !dead.includes(d)); fields.push("fcmTokens"); }
    await db.commit([{ path: `${me}/meta/settings`, data: patch, fields }]);
  }

  async function daily(p: Person) {
    const { me, settings } = p;
    const [accounts, txs, bills, billInstances, categories, market] = await Promise.all([
      db.list<Account>(`${me}/accounts`), db.list<Tx>(`${me}/txs`), db.list<Bill>(`${me}/bills`),
      db.list<BillInstance>(`${me}/billInstances`), db.list<Category>(`${me}/categories`), db.get<Market>(`${me}/meta/market`),
    ]);
    const { writes, notes } = planDaily({ accounts, txs, bills, billInstances, categories, settings, market }, today, now);
    console.log(`dia ${today}: ${writes.length} gravações`, countBy(writes, (w) => w.col));
    if (!dry && writes.length) await db.commit(writes.map((w) => ({ path: `${me}/${w.col}/${w.data.id}`, data: w.data, stamp: true })));
    await notify(p, notes);
  }

  async function celular(p: Person) {
    const { me, settings } = p;
    // o MacroDroid grava sem "createdAt": vale a hora em que chegou no servidor ("u")
    const inbox = (await db.where<InboxItem & { u?: number }>(me, "inbox", "type", "notificacao")).map((i) => ({ ...i, createdAt: i.createdAt ?? i.u ?? now }));
    console.log(`notificações do celular: ${inbox.length}`);
    if (!inbox.length) return;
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
    await notify(p, plan.notes);
  }

  async function teste(p: Person) {
    if (!p.mine) return; // só o dono testa: ninguém mais recebe aviso de teste
    const devices = p.settings.fcmTokens ?? [];
    console.log(`aparelhos com notificação: ${devices.length}`);
    if (!devices.length || dry) return;
    const note: Note = { key: `teste_${now}`, kind: "bills", title: "Grana", body: "Notificações funcionando neste aparelho.", url: "./#/inicio", tag: "teste" };
    const dead = await sendAll(project, token, devices, [note]);
    console.log(`enviadas: ${devices.length - dead.length}, aparelhos que não existem mais: ${dead.length}`);
  }

  /** Um de cada vez; se der errado com um, segue para o próximo e o robô termina com erro (o GitHub avisa). */
  let failed = 0;
  async function each(f: (p: Person) => Promise<void>) {
    for (const p of people) {
      try { await f(p); } catch (e) { failed++; console.error(`falhou para uma pessoa: ${safe((e as Error).message)}`); }
    }
  }

  if (job === "market") {
    // busca uma vez só o que todos precisam; cada um recebe só o que é dele
    const accounts = new Map<Person, Account[]>();
    let prev: Market | null = null;
    await each(async (p) => {
      accounts.set(p, await db.list<Account>(`${p.me}/accounts`));
      const old = await db.get<Market>(`${p.me}/meta/market`);
      if (old) prev = { ...old, ...(prev ?? {}), quotes: { ...old.quotes, ...prev?.quotes }, coins: { ...old.coins, ...prev?.coins } };
    });
    const market = await fetchMarket(prev, wantedOf([...accounts.values()].flat()), now);
    console.log(`mercado: BTC US$ ${market.btc?.usd ?? "?"} (${market.btc?.ch24?.toFixed(1) ?? "?"}% 24h), CDI ${market.cdi?.annualPct ?? "?"}%, dólar ${market.usdbrl ?? "?"}, ${market.news?.length ?? 0} notícias`);
    await each(async (p) => {
      const list = accounts.get(p);
      if (!list) return;
      if (!dry) await db.commit([{ path: `${p.me}/meta/market`, data: marketFor(market, list) as unknown as Record<string, unknown> }]);
      // a tarefa do Gmail é só do dono: para os outros o app nem fala nisso
      if (p.mine && !p.settings.gmail && !dry) await db.commit([{ path: `${p.me}/meta/settings`, data: { gmail: true }, fields: ["gmail"] }]);
      await notify(p, planMarketNotes(market, today));
    });
  } else if (job === "daily") await each(daily);
  else if (job === "celular") await each(celular);
  else if (job === "teste") await each(teste);
  else throw new Error(`job desconhecido: ${job} (use market, daily, celular ou teste)`);
  if (failed) Deno.exit(1);
} catch (e) {
  // mensagem limpa: o registro do GitHub Actions é público
  console.error(`o robô falhou: ${safe((e as Error).message)}`);
  Deno.exit(1);
}
