// Preços das criptos ao vivo, direto da Binance (WebSocket público, sem chave). US$ e R$ no mesmo fluxo.
import { useEffect, useState } from "react";

export interface LivePrice { usd: number; brl: number | null; ch24: number; at: number }

const FLUSH = 2000; // junta as mudanças e atualiza a tela a cada 2 s
const stream = (pair: string) => `${pair.toLowerCase()}@miniTicker`;

/** Bitcoin sempre, mais as moedas pedidas. Moeda que a Binance não tem simplesmente não aparece (vale a do robô). */
export function useLivePrices(coins: string[], enabled = true): Record<string, LivePrice> {
  const [v, setV] = useState<Record<string, LivePrice>>({});
  const key = coins.filter((c) => /^[A-Z0-9]{2,12}$/.test(c) && c !== "BTC").join(",");
  useEffect(() => {
    if (!enabled) return;
    const list = ["BTC", ...(key ? key.split(",") : [])];
    const url = `wss://stream.binance.com:9443/stream?streams=${[...list.filter((c) => c !== "USDT").map((c) => stream(`${c}USDT`)), stream("BTCBRL"), stream("USDTBRL")].join("/")}`;
    const raw = new Map<string, { c: number; o: number }>();
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: number | undefined;
    let flush: number | undefined;
    let alive = true;
    const publish = () => {
      flush = undefined;
      const now = Date.now();
      const usdt = raw.get("USDTBRL");
      const out: Record<string, LivePrice> = {};
      for (const c of list) {
        if (c === "USDT") { if (usdt) out.USDT = { usd: 1, brl: usdt.c, ch24: (usdt.c / usdt.o - 1) * 100, at: now }; continue; }
        const p = raw.get(`${c}USDT`);
        if (!p) continue;
        const brl = (c === "BTC" ? raw.get("BTCBRL")?.c : undefined) ?? (usdt ? p.c * usdt.c : null);
        out[c] = { usd: p.c, brl, ch24: (p.c / p.o - 1) * 100, at: now };
      }
      setV((prev) => ({ ...prev, ...out }));
    };
    const open = () => {
      if (!alive || document.hidden) return;
      ws = new WebSocket(url);
      ws.onmessage = (e) => {
        const { data } = JSON.parse(e.data) as { data?: { s: string; c: string; o: string } };
        if (!data?.s) return;
        retry = 0;
        const first = raw.size < 3;
        raw.set(data.s, { c: +data.c, o: +data.o });
        flush ??= setTimeout(publish, first ? 300 : FLUSH);
      };
      ws.onclose = () => {
        if (!alive) return;
        timer = setTimeout(open, Math.min(30000, 2000 * 2 ** retry++));
      };
    };
    // na aba escondida, desliga (economiza bateria no celular)
    const vis = () => {
      if (document.hidden) ws?.close();
      else if (!ws || ws.readyState === WebSocket.CLOSED) open();
    };
    open();
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearTimeout(flush);
      document.removeEventListener("visibilitychange", vis);
      ws?.close();
    };
  }, [enabled, key]);
  return v;
}

export interface DayPrice { brl: number; usd: number | null; rate: number | null } // rate: dólar do dia

const DAY = 86_400_000;
async function closeOn(pair: string, day: number): Promise<number | null> {
  try {
    const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${pair}&interval=1d&startTime=${day}&limit=1`);
    if (!r.ok) return null;
    const k = (await r.json()) as [number, string, string, string, string][];
    return k[0] && k[0][0] < day + DAY ? Number(k[0][4]) : null; // sem dado naquele dia, a Binance devolve o primeiro dia seguinte
  } catch {
    return null;
  }
}

/** Preço de fechamento de uma cripto num dia passado (e o dólar daquele dia). null = não achei: a pessoa digita. */
export async function priceOnDay(ticker: string, date: string): Promise<DayPrice | null> {
  const day = Date.parse(`${date}T00:00:00Z`);
  if (!/^[A-Z0-9]{2,12}$/.test(ticker) || !(day < Date.now())) return null;
  const [usdt, brl, usd] = await Promise.all([
    closeOn("USDTBRL", day),
    ticker === "USDT" ? null : closeOn(`${ticker}BRL`, day),
    ticker === "USDT" ? 1 : closeOn(`${ticker}USDT`, day),
  ]);
  const reais = brl ?? (usd && usdt ? usd * usdt : null);
  return reais ? { brl: reais, usd: usd ?? (usdt ? reais / usdt : null), rate: usdt } : null;
}
