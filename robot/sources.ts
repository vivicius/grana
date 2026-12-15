// De onde vêm os números do painel Mercado. Cada fonte é independente: se uma falhar, fica o valor anterior.
import type { Market, NewsItem } from "../src/domain/types.ts";
import { safe } from "./safe.ts";

const UA = { "user-agent": "Mozilla/5.0 (grana-robo)" };
async function json(url: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
const brDate = (s: string) => s.split("/").reverse().join("-"); // dd/mm/aaaa -> aaaa-mm-dd

/** Banco Central (SGS): últimos n valores de uma série. */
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

export async function fetchMarket(prev: Market | null, tickers: string[], now: number): Promise<Market> {
  const m: Market = { ...(prev ?? {}), updatedAt: now };

  const [cdiDay, cdiYear, selic, ipca] = await Promise.all([
    attempt("CDI diário", () => sgs(12, 1)),
    attempt("CDI anual", () => sgs(4389, 1)),
    attempt("Selic", () => sgs(432, 1)),
    attempt("IPCA", () => sgs(433, 12)),
  ]);
  if (cdiDay?.[0]) m.cdi = { date: cdiDay[0].date, dailyPct: cdiDay[0].value, annualPct: cdiYear?.[0]?.value ?? m.cdi?.annualPct ?? 0 };
  if (selic?.[0]) m.selic = selic[0].value;
  if (ipca?.length === 12) m.ipca12m = Math.round((ipca.reduce((acc, x) => acc * (1 + x.value / 100), 1) - 1) * 10000) / 100;

  const usd = await attempt("dólar", () => json("https://economia.awesomeapi.com.br/json/last/USD-BRL"));
  if (usd?.USDBRL?.bid) m.usdbrl = Number(usd.USDBRL.bid);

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

  const fng = await attempt("medo e ganância", () => json("https://api.alternative.me/fng/?limit=1"));
  if (fng?.data?.[0]) m.fng = { value: Number(fng.data[0].value), label: fng.data[0].value_classification };

  // cotações de ações/BDRs: Yahoo (sem chave); brapi se houver BRAPI_TOKEN
  const quotes = { ...(m.quotes ?? {}) };
  for (const t of tickers) {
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
      const prevClose = meta.chartPreviousClose ?? meta.previousClose;
      return { price: meta.regularMarketPrice, ch: prevClose ? (meta.regularMarketPrice / prevClose - 1) * 100 : 0 };
    });
    if (q) quotes[t] = { ...q, at: now };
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
