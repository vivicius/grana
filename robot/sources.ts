// De onde vêm os números do painel Mercado. Cada fonte é independente: se uma falhar, fica o valor anterior.
import type { Market, NewsItem } from "../src/domain/types.ts";
import { fetchFunds } from "./funds.ts";
import { safe } from "./safe.ts";

const UA = { "user-agent": "Mozilla/5.0 (grana-robo)" };
// Os servidores do GitHub são compartilhados: às vezes uma API responde "muitos pedidos" (429), 304 ou 5xx.
// Tenta de novo uma vez, 2 s depois, antes de desistir.
const transient = (status: number) => status === 304 || status === 429 || status >= 500;
async function json(url: string, headers: Record<string, string> = {}, tries = 2) {
  for (let i = 1; ; i++) {
    let r: Response;
    try {
      r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(20000) });
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((ok) => setTimeout(ok, 2000));
      continue;
    }
    if (r.ok) {
      // às vezes o Banco Central responde 200 com uma página XML de erro: conta como falha passageira
      const text = await r.text();
      try { return JSON.parse(text); } catch {
        if (i >= tries) throw new Error(`resposta não é JSON ${url}`);
        await new Promise((ok) => setTimeout(ok, 3000));
        continue;
      }
    }
    await r.body?.cancel();
    if (!transient(r.status) || i >= tries) throw new Error(`${r.status} ${url}`);
    await new Promise((ok) => setTimeout(ok, 2000));
  }
}
const brDate = (s: string) => s.split("/").reverse().join("-"); // dd/mm/aaaa -> aaaa-mm-dd

/** Banco Central (SGS) por período: a API passou a recusar "últimos N" acima de 10 (responde 304). */
async function sgsSince(code: number, months: number, now: number): Promise<{ date: string; value: number }[]> {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  const br = (x: Date) => `${String(x.getUTCDate()).padStart(2, "0")}/${String(x.getUTCMonth() + 1).padStart(2, "0")}/${x.getUTCFullYear()}`;
  const rows = await json(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${br(d)}&dataFinal=${br(new Date(now))}`);
  return (rows as { data: string; valor: string }[]).map((r) => ({ date: brDate(r.data), value: Number(r.valor) }));
}

/** Banco Central (SGS): últimos n valores de uma série (n até 10). */
async function sgs(code: number, n: number): Promise<{ date: string; value: number }[]> {
  const rows = await json(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados/ultimos/${n}?formato=json`);
  return (rows as { data: string; valor: string }[]).map((r) => ({ date: brDate(r.data), value: Number(r.valor) }));
}

async function attempt<T>(name: string, f: () => Promise<T>): Promise<T | undefined> {
  try { return await f(); } catch (e) { console.warn(`fonte ${name} falhou: ${safe((e as Error).message)}`); return undefined; }
}

function decodeXml(s: string) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

/** Manchetes do Google Notícias (RSS), em português. */
async function news(q: string, topic: NewsItem["topic"]): Promise<NewsItem[]> {
  const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status} notícias`);
  const xml = await r.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 10);
  return items.map(([, it]) => {
    const tag = (t: string) => decodeXml(it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "");
    const source = tag("source");
    const title = tag("title").replace(new RegExp(`\\s+-\\s+${source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "");
    const d = new Date(tag("pubDate"));
    return { title, link: tag("link"), source, date: isNaN(+d) ? "" : d.toISOString(), topic };
  }).filter((n) => n.title && n.link.startsWith("https://"));
}

/** O que buscar além do básico: códigos da bolsa, criptos (sem o Bitcoin) e CNPJs de fundos. */
export interface Wanted { tickers: string[]; coins: string[]; funds: string[] }
const FUND_EVERY = 12 * 3600_000; // a CVM atualiza uma vez por dia

export async function fetchMarket(prev: Market | null, want: Wanted, now: number): Promise<Market> {
  const m: Market = { ...(prev ?? {}), updatedAt: now };

  const [cdiDay, cdiYear, selic, ipca] = await Promise.all([
    attempt("CDI diário", () => sgs(12, 1)),
    attempt("CDI anual", () => sgs(4389, 1)),
    attempt("Selic", () => sgs(432, 1)),
    attempt("IPCA", async () => (await sgsSince(433, 15, now)).slice(-12)),
  ]);
  if (cdiDay?.[0]) m.cdi = { date: cdiDay[0].date, dailyPct: cdiDay[0].value, annualPct: cdiYear?.[0]?.value ?? m.cdi?.annualPct ?? 0 };
  if (selic?.[0]) m.selic = selic[0].value;
  if (ipca?.length === 12) m.ipca12m = Math.round((ipca.reduce((acc, x) => acc * (1 + x.value / 100), 1) - 1) * 10000) / 100;

  const usd = await attempt("dólar", () => json("https://economia.awesomeapi.com.br/json/last/USD-BRL"));
  if (usd?.USDBRL?.bid) m.usdbrl = Number(usd.USDBRL.bid);
  else {
    // reserva oficial: dólar comercial (venda) do Banco Central, série 1 do SGS
    const bcb = await attempt("dólar (Banco Central)", () => sgs(1, 1));
    if (bcb?.[0]?.value) m.usdbrl = bcb[0].value;
  }

  // CoinGecko (a Binance bloqueia os servidores do GitHub, que ficam nos EUA)
  const cg = await attempt("bitcoin", () => json("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin&price_change_percentage=24h,7d,30d"));
  const cgBrl = await attempt("bitcoin em reais", () => json("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl"));
  const b = cg?.[0];
  if (b?.current_price) {
    m.btc = {
      usd: b.current_price,
      brl: cgBrl?.bitcoin?.brl ?? (m.usdbrl ? b.current_price * m.usdbrl : m.btc?.brl ?? 0),
      ch24: b.price_change_percentage_24h_in_currency ?? b.price_change_percentage_24h ?? 0,
      ch7d: b.price_change_percentage_7d_in_currency,
      ch30d: b.price_change_percentage_30d_in_currency,
    };
  }

  if (want.coins.length) {
    const got = await attempt("outras criptos", () => json(`https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd,brl&include_24hr_change=true&symbols=${encodeURIComponent(want.coins.join(",").toLowerCase())}`));
    const coins = { ...(m.coins ?? {}) };
    for (const t of want.coins) {
      const c = got?.[t.toLowerCase()];
      if (c?.brl) coins[t] = { usd: c.usd ?? 0, brl: c.brl, ch24: c.brl_24h_change ?? c.usd_24h_change ?? 0, at: now };
    }
    m.coins = coins;
  }

  const fng = await attempt("medo e ganância", () => json("https://api.alternative.me/fng/?limit=1"));
  if (fng?.data?.[0]) m.fng = { value: Number(fng.data[0].value), label: fng.data[0].value_classification };

  // cotações de ações/BDRs: Yahoo (sem chave); brapi se houver BRAPI_TOKEN
  const quotes = { ...(m.quotes ?? {}) };
  for (const t of want.tickers) {
    const q = await attempt("cotação de ação", async () => {
      const token = Deno.env.get("BRAPI_TOKEN");
      if (token) {
        const r = await json(`https://brapi.dev/api/quote/${t}`, { authorization: `Bearer ${token}` });
        const x = r.results?.[0];
        if (x?.regularMarketPrice) return { price: x.regularMarketPrice, ch: x.regularMarketChangePercent ?? 0 };
      }
      const y = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${t}.SA?range=5d&interval=1d`);
      const meta = y.chart?.result?.[0]?.meta;
      if (!meta?.regularMarketPrice) throw new Error("sem preço");
      // o fechamento do dia anterior: "chartPreviousClose" é o de antes dos 5 dias (daria a variação da semana)
      const closes = ((y.chart.result[0].indicators?.quote?.[0]?.close ?? []) as (number | null)[]).filter((c) => c != null) as number[];
      const prevClose = closes.length > 1 ? closes[closes.length - 2] : null;
      return { price: meta.regularMarketPrice, ch: prevClose ? (meta.regularMarketPrice / prevClose - 1) * 100 : 0 };
    });
    if (q) quotes[t] = { ...q, at: now };
  }
  const stale = want.funds.filter((c) => now - (quotes[c]?.at ?? 0) > FUND_EVERY);
  if (stale.length) {
    const got = await attempt("cotas de fundos (CVM)", () => fetchFunds(stale, now));
    for (const [k, q] of got ?? []) quotes[k] = { ...q, at: now };
  }
  if (Object.keys(quotes).length) m.quotes = quotes;

  const [cripto, mercado] = await Promise.all([
    attempt("notícias cripto", () => news("bitcoin OR criptomoedas when:2d", "cripto")),
    attempt("notícias mercado", () => news("Selic OR \"Tesouro Direto\" OR Ibovespa OR CDI when:2d", "mercado")),
  ]);
  if (cripto || mercado) {
    const all = [...(cripto ?? m.news?.filter((n) => n.topic === "cripto") ?? []), ...(mercado ?? m.news?.filter((n) => n.topic === "mercado") ?? [])];
    m.news = all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  }
  return m;
}
